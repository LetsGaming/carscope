import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { FastifyInstance } from "fastify";
import { build } from "../../apps/api/src/app.ts";
import { addressKey } from "../../apps/api/src/plugins/rate-limit.ts";
import { loginWarnings } from "../../apps/api/src/plugins/auth.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { issueKey, scopesToColumn, SCOPE } from "../../apps/api/src/services/api-keys.ts";

const PASSWORD = "correct horse battery";

const config = (env: NodeJS.ProcessEnv = {}) => loadConfig({
  DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock",
  OWNER_PASSWORD: PASSWORD, ...env,
});

async function start(t: TestContext, env: NodeJS.ProcessEnv = {}): Promise<FastifyInstance> {
  const app = await build({ config: config(env), withScheduler: false });
  t.after(() => app.close());
  return app;
}

const login = (app: FastifyInstance, password: unknown = PASSWORD) =>
  app.inject({ method: "POST", url: "/api/session", payload: { password } });

async function cookieFor(app: FastifyInstance): Promise<string> {
  const res = await login(app);
  assert.equal(res.statusCode, 204);
  const pair = String(res.headers["set-cookie"]).split(";")[0] ?? "";
  assert.match(pair, /^carscope_session=[A-Za-z0-9_-]{43}$/);
  return pair;
}

const status = async (app: FastifyInstance, headers: Record<string, string> = {}) => {
  const res = await app.inject({ url: "/api/session", headers });
  assert.equal(res.statusCode, 200);
  return res.json<{ owner: boolean; loginAvailable: boolean }>();
};

test("a short OWNER_PASSWORD stops the start, without naming the password", () => {
  assert.throws(() => config({ OWNER_PASSWORD: "elevenchars" }), (error: Error) =>
    error.message.includes("OWNER_PASSWORD") && !error.message.includes("elevenchars"));
  assert.equal(config({ OWNER_PASSWORD: "twelve chars" }).ownerPassword, "twelve chars");
  assert.equal(config({ OWNER_PASSWORD: "" }).ownerPassword, null);
});

test("login sets a strict, script-proof cookie for 30 days", async (t) => {
  const app = await start(t);
  const cookie = String((await login(app)).headers["set-cookie"]);
  assert.match(cookie, /; HttpOnly/);
  assert.match(cookie, /; SameSite=Strict/);
  assert.match(cookie, /; Path=\//);
  assert.match(cookie, /; Max-Age=2592000/);
  assert.doesNotMatch(cookie, /Secure/);
});

test("the cookie is Secure with HTTPS=true", async (t) => {
  const app = await start(t, { HTTPS: "true" });
  assert.match(String((await login(app)).headers["set-cookie"]), /; Secure/);
});

test("the cookie makes the caller the owner, and logout ends it", async (t) => {
  const app = await start(t);
  assert.deepEqual(await status(app), { owner: false, loginAvailable: true });

  const cookie = await cookieFor(app);
  assert.equal((await status(app, { cookie })).owner, true);
  assert.equal((await status(app, { cookie: `theme=dark; ${cookie}` })).owner, true);

  const out = await app.inject({ method: "DELETE", url: "/api/session", headers: { cookie } });
  assert.equal(out.statusCode, 204);
  assert.match(String(out.headers["set-cookie"]), /^carscope_session=;.*Max-Age=0/);
  assert.equal((await status(app, { cookie })).owner, false);
});

test("a session past its expiry is a visitor", async (t) => {
  const app = await start(t);
  const cookie = await cookieFor(app);
  app.db.prepare("UPDATE sessions SET expires_at = ?").run(new Date(Date.now() - 1_000).toISOString());
  assert.equal((await status(app, { cookie })).owner, false);
});

test("a changed password ends every session", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "carscope-session-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { DATA_DIR: dir, DATABASE_FILE: join(dir, "db.sqlite") };

  const first = await build({ config: config(env), withScheduler: false });
  const cookie = await cookieFor(first);
  await first.close();

  const same = await build({ config: config(env), withScheduler: false });
  assert.equal((await status(same, { cookie })).owner, true);
  await same.close();

  const changed = await build({ config: config({ ...env, OWNER_PASSWORD: "another long password" }), withScheduler: false });
  assert.equal((await status(changed, { cookie })).owner, false);
  await changed.close();

  const unset = await build({ config: config({ ...env, OWNER_PASSWORD: "" }), withScheduler: false });
  assert.deepEqual(await status(unset, { cookie }), { owner: false, loginAvailable: false });
  await unset.close();
});

test("a wrong, empty or oversized password is refused, never a fault", async (t) => {
  const app = await start(t);
  assert.equal((await login(app, "wrong password here")).statusCode, 401);
  assert.equal((await login(app, "")).statusCode, 401);
  assert.equal((await login(app, "x".repeat(10_000))).statusCode, 400);
  assert.equal((await login(app, 123456789012)).statusCode, 400);
  const empty = await app.inject({ method: "POST", url: "/api/session" });
  assert.equal(empty.statusCode, 400);
});

test("with no password set, login is 401", async (t) => {
  const app = await start(t, { OWNER_PASSWORD: "" });
  assert.equal((await login(app)).statusCode, 401);
  assert.equal((await login(app, "")).statusCode, 401);
});

test("a malformed Cookie header is a visitor", async (t) => {
  const app = await start(t);
  for (const cookie of [";;=x%", "carscope_session", "carscope_session=", "carscope_session=%E0%A4%A", `carscope_session=${"a".repeat(5_000)}`]) {
    assert.equal((await status(app, { cookie })).owner, false, cookie.slice(0, 40));
  }
});

test("the sixth login try in the window is 429", async (t) => {
  const app = await start(t);
  for (let i = 0; i < 5; i++) assert.equal((await login(app, "wrong password here")).statusCode, 401);
  assert.equal((await login(app)).statusCode, 429);
});

test("a write key counts as the owner", async (t) => {
  const app = await start(t);
  const as = async (scopes: Parameters<typeof scopesToColumn>[0]) => {
    const issued = issueKey();
    app.apiKeys.insert({
      prefix: issued.prefix, tokenHash: issued.tokenHash, label: "t", scopes: scopesToColumn(scopes), expiresAt: null,
    });
    return (await status(app, { authorization: `Bearer ${issued.token}` })).owner;
  };
  assert.equal(await as([SCOPE.write]), true);
  assert.equal(await as([]), false);
});

test("the plaintext token is never stored", async (t) => {
  const app = await start(t);
  const token = (await cookieFor(app)).split("=")[1];
  const row = app.db.prepare("SELECT token_hash FROM sessions").get();
  assert.notEqual(row?.["token_hash"], token);
});

test("one IPv6 /64 is one address for the limit", () => {
  assert.equal(addressKey("2001:db8::1"), addressKey("2001:db8:0:0:ffff::2"));
  assert.equal(addressKey("2001:DB8:0000::1"), addressKey("2001:db8::1"));
  assert.equal(addressKey("fe80::1%eth0"), addressKey("fe80::2"));
  assert.notEqual(addressKey("2001:db8:0:1::1"), addressKey("2001:db8::1"));
  assert.equal(addressKey("::ffff:192.0.2.7"), "192.0.2.7");
  assert.equal(addressKey("::ffff:c000:207"), "192.0.2.7");
  assert.equal(addressKey("192.0.2.7"), "192.0.2.7");
  assert.equal(addressKey("not an address"), "not an address");
});

test("login tries from one /64 share the limit", async (t) => {
  const app = await start(t);
  const from = (remoteAddress: string) => app.inject({
    method: "POST", url: "/api/session", remoteAddress, payload: { password: "wrong password here" },
  });
  for (let i = 1; i <= 5; i++) assert.equal((await from(`2001:db8::${i}`)).statusCode, 401);
  assert.equal((await from("2001:db8:0:0:ffff::2")).statusCode, 429);
  assert.equal((await from("2001:db8:0:1::1")).statusCode, 401);
});

test("an OWNER_PASSWORD the login body cannot carry stops the start", async (t) => {
  assert.throws(() => config({ OWNER_PASSWORD: "x".repeat(201) }), /OWNER_PASSWORD/);
  const longest = "x".repeat(200);
  const app = await start(t, { OWNER_PASSWORD: longest });
  assert.equal((await login(app, longest)).statusCode, 204);
});

test("trusting every proxy with a password set is warned about", () => {
  const [warning, ...rest] = loginWarnings(config({ TRUST_PROXY: "true" }));
  assert.match(warning ?? "", /TRUST_PROXY.*CIDR/);
  assert.deepEqual(rest, []);
  assert.deepEqual(loginWarnings(config({ TRUST_PROXY: "127.0.0.1" })), []);
  assert.deepEqual(loginWarnings(config()), []);
  assert.match(loginWarnings(config({ OWNER_PASSWORD: "", TRUST_PROXY: "true" })).join(), /nobody can log in/);
});
