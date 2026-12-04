import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadConfig } from "../../apps/api/src/config.ts";
import { openDatabase } from "../../apps/api/src/db/index.ts";

test("an empty setting means unset, not configured-with-nothing", () => {
  // `.env.example` lists optional keys with nothing after the `=`, to document
  // that they exist. Read literally, an empty CDP endpoint looks configured and
  // routes every fetch through a connection to nowhere.
  const c = loadConfig({
    COLLECT_BROWSER_CDP: "",
    COLLECT_BROWSER_PROFILE_DIR: "",
    COLLECT_BROWSER_CHANNEL: "",
    COLLECT_BROWSER_USER_AGENT: "   ",
    WEB_ROOT: "",
  });

  assert.equal(c.collect.browserCdp, null);
  assert.equal(c.collect.browserProfileDir, null);
  assert.equal(c.collect.browserChannel, null);
  assert.equal(c.collect.browserUserAgent, null);
  assert.equal(c.webRoot, null);
});

test("an empty setting falls back to the default rather than blanking it", () => {
  const c = loadConfig({ DATA_DIR: "", LOG_LEVEL: "  ", COLLECT_LOCALE: "" });
  assert.equal(c.dataDir, "./data");
  assert.equal(c.logLevel, "info");
  assert.equal(c.collect.locale, "de-DE");
});

test("a real setting is still honoured, and trimmed", () => {
  const c = loadConfig({ COLLECT_BROWSER_CDP: " http://127.0.0.1:9222 ", DATA_DIR: "/srv/carscope" });
  assert.equal(c.collect.browserCdp, "http://127.0.0.1:9222");
  assert.equal(c.dataDir, "/srv/carscope");
});

test("an unwritable data directory says so, instead of failing as SQLite", (t) => {
  // SQLite reports it as "unable to open database file", which reads like a
  // corrupt database. In a container it is almost always a bind mount Docker
  // created as root while the process runs as someone else.
  const dir = mkdtempSync(join(tmpdir(), "carscope-"));
  t.after(() => { chmodSync(dir, 0o755); rmSync(dir, { recursive: true, force: true }); });
  chmodSync(dir, 0o555);

  if (process.getuid?.() === 0) return; // root writes anywhere; nothing to prove.

  assert.throws(
    () => openDatabase(join(dir, "carscope.sqlite")),
    /not writable by uid \d+.*CARSCOPE_UID/s,
  );
});

test("TRUST_PROXY is false unless explicitly set — the only safe default behind an unknown network", () => {
  assert.equal(loadConfig({}).trustProxy, false);
  assert.equal(loadConfig({ TRUST_PROXY: "" }).trustProxy, false);
  assert.equal(loadConfig({ TRUST_PROXY: "true" }).trustProxy, true);
  assert.equal(loadConfig({ TRUST_PROXY: "false" }).trustProxy, false);
  assert.deepEqual(loadConfig({ TRUST_PROXY: "10.0.0.0/8, 127.0.0.1" }).trustProxy, ["10.0.0.0/8", "127.0.0.1"]);
});

test("TRUST_PROXY refuses a hop count and says what to set instead", () => {
  for (const value of ["1", "2", " 2 ", "0", "-1", "10.0.0.0/8, 2"]) {
    assert.throws(
      () => loadConfig({ TRUST_PROXY: value }),
      /TRUST_PROXY.*hop count.*address.*CIDR.*false/s,
      `expected ${JSON.stringify(value)} to be refused`,
    );
  }
});

test("TRUST_PROXY keeps single addresses, IPv6 ranges and named ranges", () => {
  assert.deepEqual(loadConfig({ TRUST_PROXY: "172.18.0.1" }).trustProxy, ["172.18.0.1"]);
  assert.deepEqual(loadConfig({ TRUST_PROXY: "fd00::/8,::1" }).trustProxy, ["fd00::/8", "::1"]);
  assert.deepEqual(loadConfig({ TRUST_PROXY: "loopback" }).trustProxy, ["loopback"]);
});

test("a zero-meaning setting like a cache TTL is not treated as unset", () => {
  // `int()` folds 0 back to the default, which is right for a page size but
  // wrong for PUBLIC_CACHE_TTL_MS=0, whose whole point is to disable caching.
  assert.equal(loadConfig({ PUBLIC_CACHE_TTL_MS: "0" }).public.cacheTtlMs, 0);
  assert.equal(loadConfig({}).public.cacheTtlMs, 30_000, "still defaults when genuinely unset");
});

test("a writable directory is created on demand, however deep", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "carscope-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const db = openDatabase(join(dir, "nested", "deeper", "carscope.sqlite"));
  t.after(() => db.close());
  assert.ok(db.prepare("SELECT name FROM schema_migrations").all().length > 0);
});

