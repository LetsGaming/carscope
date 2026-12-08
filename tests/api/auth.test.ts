import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { EMPTY_CRITERIA } from "@carscope/core";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { issueKey, scopesToColumn, SCOPE, type Scope } from "../../apps/api/src/services/api-keys.ts";
import { ownerHeaders } from "./helpers.ts";

const PASSWORD = "correct horse battery";
const SESSION_HEADER = { "x-carscope-request": "1" };

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Access = "visitor" | "owner" | "admin";

/** Every route under /api outside the public namespace. A new route must be added here. */
const ROUTES: readonly (readonly [Method, string, Access])[] = [
  ["GET", "/api/health", "visitor"],
  ["GET", "/api/session", "visitor"],
  ["POST", "/api/session", "visitor"],
  ["DELETE", "/api/session", "visitor"],
  ["GET", "/api/searches", "visitor"],
  ["GET", "/api/searches/:id/vehicles", "visitor"],
  ["GET", "/api/searches/:id/market", "visitor"],
  ["GET", "/api/vehicles", "visitor"],
  ["GET", "/api/vehicles/:id", "visitor"],
  ["GET", "/api/vehicles/:id/prices", "visitor"],
  ["GET", "/api/market", "visitor"],
  ["GET", "/api/sources", "visitor"],
  ["POST", "/api/submissions", "visitor"],

  ["POST", "/api/searches", "owner"],
  ["PUT", "/api/searches/:id", "owner"],
  ["DELETE", "/api/searches/:id", "owner"],
  ["POST", "/api/searches/:id/collect", "owner"],
  ["DELETE", "/api/vehicles/:id", "owner"],
  ["POST", "/api/vehicles/:id/restore", "owner"],
  ["POST", "/api/vehicles/:id/release", "owner"],
  ["POST", "/api/collect", "owner"],
  ["GET", "/api/collect", "owner"],
  ["GET", "/api/events", "owner"],
  ["PATCH", "/api/sources/:id", "owner"],
  ["GET", "/api/submissions", "owner"],
  ["POST", "/api/submissions/:id/accept", "owner"],
  ["DELETE", "/api/submissions/:id", "owner"],

  ["GET", "/api/webhooks", "admin"],
  ["POST", "/api/webhooks", "admin"],
  ["DELETE", "/api/webhooks/:id", "admin"],
];

const PROTECTED = ROUTES.filter(([, , access]) => access !== "visitor");

const config = (env: NodeJS.ProcessEnv = {}) => loadConfig({
  DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock",
  OWNER_PASSWORD: PASSWORD, ...env,
});

async function start(t: TestContext, env: NodeJS.ProcessEnv = {}): Promise<FastifyInstance> {
  const app = await build({ config: config(env), withScheduler: false });
  t.after(async () => {
    await app.collectionIdle();
    await app.close();
  });
  return app;
}

/** The stream never ends, so the response is taken as soon as its headers arrive. */
async function call(app: FastifyInstance, method: Method, route: string, headers: Record<string, string> = {}) {
  const url = route.replace(":id", route.startsWith("/api/sources") ? "mock" : "nope");
  const res = await app.inject({ method, url, headers, payloadAsStream: url === "/api/events" });
  if (url === "/api/events" && res.statusCode === 200) res.stream().destroy();
  return res;
}

function keyHeaders(app: FastifyInstance, scopes: readonly Scope[]): { authorization: string } {
  const issued = issueKey();
  app.apiKeys.insert({
    prefix: issued.prefix, tokenHash: issued.tokenHash, label: "t", scopes: scopesToColumn(scopes), expiresAt: null,
  });
  return { authorization: `Bearer ${issued.token}` };
}

async function cookieFor(app: FastifyInstance): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/session", payload: { password: PASSWORD } });
  return String(res.headers["set-cookie"]).split(";")[0] ?? "";
}

const SEARCH = {
  name: "x", criteria: { ...EMPTY_CRITERIA, make: "Nissan", postalCode: "80331", radiusKm: 50 },
};

async function createSearch(app: FastifyInstance): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/searches", headers: ownerHeaders(app), payload: SEARCH });
  assert.equal(res.statusCode, 201);
  return res.json<{ id: string }>().id;
}

test("the table names every registered route", async (t) => {
  const seen = new Set<string>();
  const app = await build({
    config: config(),
    withScheduler: false,
    onRoute: (route) => {
      for (const method of [route.method].flat()) {
        if (method === "HEAD" || method === "OPTIONS" || !route.url.startsWith("/api/")) continue;
        const url = route.url.replace(/\/$/, "");
        if (url.startsWith("/api/public/v1/")) assert.equal(method, "GET", url);
        else seen.add(`${method} ${url}`);
      }
    },
  });
  t.after(() => app.close());
  assert.deepEqual([...seen].sort(), ROUTES.map(([method, url]) => `${method} ${url}`).sort());
});

test("a visitor, a dead key and a stray cookie get 401 on every protected route", async (t) => {
  const app = await start(t);
  const revoked = keyHeaders(app, [SCOPE.admin]);
  app.db.prepare("UPDATE api_keys SET revoked_at = ?").run(new Date().toISOString());
  const expired = keyHeaders(app, [SCOPE.admin]);
  app.db.prepare("UPDATE api_keys SET expires_at = ? WHERE revoked_at IS NULL")
    .run(new Date(Date.now() - 1_000).toISOString());
  const stray = { ...SESSION_HEADER, cookie: `carscope_session=${"a".repeat(43)}` };

  for (const [method, url] of PROTECTED) {
    for (const headers of [{}, revoked, expired, stray]) {
      const res = await call(app, method, url, headers);
      assert.equal(res.statusCode, 401, `${method} ${url} ${JSON.stringify(Object.keys(headers))}`);
    }
  }
});

test("a key without the scope gets 403", async (t) => {
  const app = await start(t);
  const unscoped = keyHeaders(app, []);
  const write = keyHeaders(app, [SCOPE.write]);
  for (const [method, url, access] of PROTECTED) {
    assert.equal((await call(app, method, url, unscoped)).statusCode, 403, `${method} ${url}`);
    const res = await call(app, method, url, write);
    if (access === "admin") assert.equal(res.statusCode, 403, `${method} ${url}`);
    else assert.ok(![401, 403].includes(res.statusCode), `${method} ${url} ${res.statusCode}`);
  }
});

test("an admin key and an owner session pass every protected route", async (t) => {
  const app = await start(t);
  const admin = ownerHeaders(app);
  const session = { ...SESSION_HEADER, cookie: await cookieFor(app) };
  for (const [method, url] of PROTECTED) {
    for (const headers of [admin, session]) {
      const res = await call(app, method, url, headers);
      assert.ok(![401, 403, 429].includes(res.statusCode), `${method} ${url} ${res.statusCode}`);
    }
  }
});

test("a session write without x-carscope-request is 403 and changes nothing", async (t) => {
  const app = await start(t);
  const id = await createSearch(app);
  const cookie = await cookieFor(app);

  for (const [method, url] of PROTECTED) {
    const res = await call(app, method, url, { cookie });
    if (method === "GET") assert.ok(![401, 403].includes(res.statusCode), `${method} ${url}`);
    else assert.equal(res.statusCode, 403, `${method} ${url}`);
  }
  const removed = await app.inject({ method: "DELETE", url: `/api/searches/${id}`, headers: { cookie } });
  assert.equal(removed.statusCode, 403);
  assert.equal(app.searches.list().length, 1);
});

test("a visitor can view cars, market, searches and sources", async (t) => {
  const app = await start(t);
  const id = await createSearch(app);
  for (const url of [
    "/api/searches", `/api/searches/${id}/vehicles`, `/api/searches/${id}/market`,
    "/api/vehicles", "/api/vehicles?held=false", "/api/market", "/api/sources", "/api/session", "/api/health",
  ]) {
    assert.equal((await app.inject({ url })).statusCode, 200, url);
  }
});

test("held cars are for the owner only, however the flag is spelled", async (t) => {
  const app = await start(t);
  const unscoped = keyHeaders(app, []);
  const cookie = await cookieFor(app);
  for (const url of ["/api/vehicles?held=true", "/api/vehicles?held=1"]) {
    assert.equal((await app.inject({ url })).statusCode, 401, url);
    assert.equal((await app.inject({ url, headers: unscoped })).statusCode, 403, url);
    assert.equal((await app.inject({ url, headers: { cookie } })).statusCode, 200, url);
    assert.equal((await app.inject({ url, headers: ownerHeaders(app) })).statusCode, 200, url);
  }
  assert.equal((await app.inject({ url: "/api/vehicles?held=true&held=true" })).statusCode, 400);
});

test("a visitor sees no postal code or radius, and keeps the counts", async (t) => {
  const app = await start(t);
  await createSearch(app);
  type Listed = { activeCount: number; criteria: { postalCode: string | null; radiusKm: number | null; make: string } };
  const list = async (headers: Record<string, string>) =>
    (await app.inject({ url: "/api/searches", headers })).json<Listed[]>()[0];

  for (const headers of [{}, keyHeaders(app, [])]) {
    const seen = await list(headers);
    assert.equal(seen?.criteria.postalCode, null);
    assert.equal(seen?.criteria.radiusKm, null);
    assert.equal(seen?.criteria.make, "Nissan");
    assert.equal(seen?.activeCount, 0);
  }
  for (const headers of [ownerHeaders(app), { cookie: await cookieFor(app) }]) {
    const seen = await list(headers);
    assert.equal(seen?.criteria.postalCode, "80331");
    assert.equal(seen?.criteria.radiusKm, 50);
  }
});

test("a visitor sees source state but no note", async (t) => {
  const app = await start(t);
  const at = new Date().toISOString();
  app.db.prepare(`
    INSERT INTO runs (source_id, search_id, started_at, finished_at, fetched, kept, created, merged, delisted, status, note)
    VALUES ('mock','s',?,?,0,0,0,0,0,'error','internal detail')`).run(at, at);
  type Source = { note: string | null; status: string; finishedAt: string | null; consecutiveFailures: number };
  const mock = async (headers: Record<string, string>) =>
    (await app.inject({ url: "/api/sources", headers })).json<(Source & { id: string })[]>().find((s) => s.id === "mock");

  const visitor = await mock({});
  assert.equal(visitor?.note, null);
  assert.equal(visitor?.status, "error");
  assert.equal(visitor?.finishedAt, at);
  assert.equal(visitor?.consecutiveFailures, 1);
  assert.equal((await mock(ownerHeaders(app)))?.note, "internal detail");
});

const READS = [
  "/api/searches", "/api/searches/nope/vehicles", "/api/searches/nope/market",
  "/api/vehicles", "/api/vehicles/nope", "/api/vehicles/nope/prices", "/api/market",
];

test("the 121st anonymous read in a minute is 429, counted across the read routes", async (t) => {
  const app = await start(t);
  const cookie = await cookieFor(app);
  for (let i = 0; i < 120; i += 1) {
    const url = READS[i % READS.length] ?? "";
    assert.notEqual((await app.inject({ url })).statusCode, 429, `read ${i + 1} ${url}`);
  }
  for (const url of READS) assert.equal((await app.inject({ url })).statusCode, 429, url);

  assert.equal((await app.inject({ url: "/api/vehicles", headers: { cookie } })).statusCode, 200);
  assert.equal((await app.inject({ url: "/api/vehicles", headers: keyHeaders(app, []) })).statusCode, 200);
  assert.equal((await app.inject({ url: "/api/vehicles", remoteAddress: "192.0.2.9" })).statusCode, 200);
});

test("anonymous reads from one /64 share the limit, and the owner has the key maximum", async (t) => {
  const app = await start(t, { RATE_LIMIT_KEY_MAX: "121" });
  const from = (remoteAddress: string, headers: Record<string, string> = {}) =>
    app.inject({ url: "/api/vehicles", remoteAddress, headers });
  for (let i = 1; i <= 120; i += 1) await from(`2001:db8::${i.toString(16)}`);
  assert.equal((await from("2001:db8:0:0:ffff::2")).statusCode, 429);

  const cookie = await cookieFor(app);
  for (let i = 0; i < 121; i += 1) assert.equal((await from("2001:db8::1", { cookie })).statusCode, 200);
  assert.equal((await from("2001:db8::1", { cookie })).statusCode, 429);
});

test("writes are limited, and refused callers do not use up the owner's budget", async (t) => {
  const app = await start(t, { RATE_LIMIT_WRITE_MAX: "2" });
  const patch = (headers: Record<string, string>) =>
    app.inject({ method: "PATCH", url: "/api/sources/mock", headers, payload: { enabled: true } });
  for (let i = 0; i < 5; i += 1) assert.equal((await patch({})).statusCode, 401);
  const owner = ownerHeaders(app);
  assert.equal((await patch(owner)).statusCode, 200);
  assert.equal((await patch(owner)).statusCode, 200);
  assert.equal((await patch(owner)).statusCode, 429);
});

test("the plaintext token is never stored, only its hash", async (t) => {
  const app = await start(t);
  const issued = issueKey();
  const row = app.apiKeys.insert({
    prefix: issued.prefix, tokenHash: issued.tokenHash, label: "t", scopes: "", expiresAt: null,
  });
  assert.notEqual(row.token_hash, issued.token);
  assert.equal(row.token_hash, issued.tokenHash);
});
