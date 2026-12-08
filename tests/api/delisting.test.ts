import { test } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { EMPTY_CRITERIA, ok, type Criteria, type RawListing, type SourceAdapter } from "@carscope/core";
import { collect } from "../../packages/collector/src/runner.ts";
import type { HttpClient } from "../../packages/collector/src/http.ts";
import { openDatabase } from "../../apps/api/src/db/index.ts";
import { VehicleRepository } from "../../apps/api/src/repositories/vehicles.ts";
import { SearchRepository } from "../../apps/api/src/repositories/searches.ts";
import { RunRepository } from "../../apps/api/src/repositories/runs.ts";
import { SqliteCollectorStore } from "../../apps/api/src/services/store.ts";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { finish, ownerHeaders } from "./helpers.ts";

const config = loadConfig({
  DATABASE_FILE: ":memory:", LOG_LEVEL: "silent",
  COLLECT_ENABLED_SOURCES: "mock", COLLECT_STORE_PHOTOS: "false",
});

const adhocId = (app: FastifyInstance): string => app.currentJob()?.id ?? "";

test("a vehicle another source is still writing is not retired mid-run", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());

  await app.inject({ method: "POST", headers: ownerHeaders(app), url: "/api/collect?force=true" });
  await finish(app);
  const before = (await app.inject({ url: "/api/vehicles" })).json<unknown[]>().length;
  assert.equal(before, 3);

  // A vehicle that exists but has no listing yet — the window between resolving
  // it and recording where it came from, which used to last a photo download.
  const now = new Date().toISOString();
  app.db.prepare(`
    INSERT INTO vehicles (id, make, model, market, identity_key, first_seen_at, last_seen_at)
    VALUES ('half-written', 'Nissan', 'Skyline', 'DE', 'k', ?, ?)
  `).run(now, now);

  // Another source finishing its run must not sweep it away.
  const removed = app.vehicles.markDelisted("other-source", "s", ["x"], now, now);
  assert.equal(removed, 0);

  const survivor = app.db.prepare("SELECT delisted_at FROM vehicles WHERE id = 'half-written'")
    .get() as { delisted_at: string | null };
  assert.equal(survivor.delisted_at, null, "a vehicle seen during this run stays");
});

test("a vehicle whose listings really are gone is retired", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());

  await app.inject({ method: "POST", headers: ownerHeaders(app), url: "/api/collect?force=true" });
  await finish(app);

  // A run starting now: everything collected earlier is fair game.
  const later = new Date(Date.now() + 60_000).toISOString();
  const removed = app.vehicles.markDelisted("mock", adhocId(app), [], later, later);
  assert.equal(removed, 3, "its listings are delisted");

  assert.equal((await app.inject({ url: "/api/vehicles?active=true" })).json<unknown[]>().length, 0);
  assert.equal((await app.inject({ url: "/api/vehicles?active=false" })).json<unknown[]>().length, 3,
    "and the price history survives the car leaving the market");
});

test("the all-time list carries when an advert ended, the active list omits it", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());

  await app.inject({ method: "POST", headers: ownerHeaders(app), url: "/api/collect?force=true" });
  await finish(app);
  const later = new Date(Date.now() + 60_000).toISOString();
  app.vehicles.markDelisted("mock", adhocId(app), [], later, later);

  type Row = { delistedAt: string | null };
  const all = (await app.inject({ url: "/api/vehicles?active=false" })).json<Row[]>();
  assert.equal(all.length, 3);
  assert.ok(all.every((r) => r.delistedAt === later), "each says when it went offline");

  const live = (await app.inject({ url: "/api/vehicles" })).json<Row[]>();
  assert.equal(live.length, 0, "the default stays active only");
});

const CARS: Readonly<Record<string, RawListing["attributes"]>> = {
  skyline: { make: "Nissan", model: "Skyline", market: "DE", mileageKm: 83_000, city: "Aaa" },
  golf: { make: "VW", model: "Golf", market: "DE", mileageKm: 12_000, city: "Bbb" },
  supra: { make: "Toyota", model: "Supra", market: "DE", mileageKm: 150_000, city: "Ccc" },
};

function world(t: { after: (fn: () => unknown) => void }) {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const vehicles = new VehicleRepository(db);
  const searches = new SearchRepository(db);
  let clock = Date.parse("2026-12-01T00:00:00.000Z");
  const now = (): Date => new Date(clock);
  const store = new SqliteCollectorStore(vehicles, new RunRepository(db), now);

  /** One later run of `searchId` in which the portal answers with `ids`. */
  const run = (searchId: string, ids: readonly string[], over: Partial<SourceAdapter> = {}) => {
    clock += 3_600_000;
    const adapter: SourceAdapter = {
      id: "portal", label: "Portal", markets: ["DE"], currency: "EUR", minIntervalMs: 0, unsupported: [],
      buildQuery: () => ({ url: "http://portal.invalid/" }),
      parseList: () => ok({
        hasMore: false,
        listings: ids.map((id): RawListing => ({
          sourceListingId: id, url: `http://portal.invalid/${id}`, title: id,
          price: 20_000, currency: "EUR", photoUrls: [], attributes: CARS[id] ?? {},
        })),
      }),
      ...over,
    };
    const http = { getText: async () => ok("") } as unknown as HttpClient;
    return collect({
      http, store, now,
      options: {
        maxPages: 1, sourceDeadlineMs: 30_000, maxDetails: 0, detailReserveMs: 0,
        enrichDetails: false, solverSources: [], rateToBase: () => 1,
      },
    }, adapter, { id: searchId, name: searchId, criteria: EMPTY_CRITERIA });
  };
  const save = (name: string): string => searches.create(name, EMPTY_CRITERIA).id;
  const live = (): string[] => db.prepare(
    "SELECT source_listing_id AS id FROM listings WHERE delisted_at IS NULL ORDER BY id",
  ).all().map((row) => String(row["id"]));
  /** The state of a database written before `listing_searches`. */
  const forgetPairs = (): void => { db.prepare("DELETE FROM listing_searches").run(); };
  const wait = (days: number): void => { clock += days * 86_400_000; };
  const endedCars = (): number => Number(db.prepare(
    "SELECT COUNT(*) AS n FROM vehicles WHERE delisted_at IS NOT NULL",
  ).get()?.["n"]);
  return { searches, run, save, live, forgetPairs, wait, endedCars };
}

test("one search does not end the car of another", async (t) => {
  const { run, save, live } = world(t);
  await run(save("a"), ["skyline"]);
  await run(save("b"), ["golf"]);
  assert.deepEqual(live(), ["golf", "skyline"]);
});

test("a car missing from the next run of its search is ended, and returns when seen again", async (t) => {
  const { run, save, live } = world(t);
  const a = save("a");
  await run(a, ["skyline", "golf"]);
  const second = await run(a, ["golf"]);
  assert.equal(second.delisted, 1);
  assert.deepEqual(live(), ["golf"]);
  await run(a, ["golf", "skyline"]);
  assert.deepEqual(live(), ["golf", "skyline"]);
});

test("skipped, no-market and empty runs end nothing", async (t) => {
  const { run, save, live } = world(t);
  const a = save("a");
  await run(a, ["skyline"]);
  await run(a, ["golf"], { buildQuery: () => ({ url: "http://portal.invalid/", skip: "no make" }) });
  await run(a, ["golf"], { markets: [] });
  await run(a, []);
  assert.deepEqual(live(), ["skyline"]);
});

test("a car of two saved searches ends only when both miss it", async (t) => {
  const { run, save, live } = world(t);
  const a = save("a");
  const b = save("b");
  await run(a, ["skyline", "golf"]);
  await run(b, ["skyline", "supra"]);
  await run(a, ["golf"]);
  assert.ok(live().includes("skyline"), "b still has it");
  await run(b, ["supra"]);
  assert.ok(!live().includes("skyline"), "both missed it");
});

test("a saved search that sees a car again keeps it against the others", async (t) => {
  const { run, save, live } = world(t);
  const a = save("a");
  const b = save("b");
  await run(a, ["skyline", "golf"]);
  await run(b, ["skyline", "supra"]);
  await run(a, ["golf"]);
  await run(b, ["supra"]);
  await run(b, ["skyline", "supra"]);
  await run(a, ["golf"]);
  assert.ok(live().includes("skyline"));
});

test("a one-off search does not keep a car alive", async (t) => {
  const { run, save, live } = world(t);
  const a = save("a");
  await run("adhoc-1", ["skyline"]);
  await run(a, ["skyline", "golf"]);
  await run(a, ["golf"]);
  assert.deepEqual(live(), ["golf"]);
});

test("a one-off search cannot end a car a saved search still has", async (t) => {
  const { run, save, live } = world(t);
  await run(save("a"), ["skyline"]);
  await run("adhoc-1", ["skyline", "golf"]);
  await run("adhoc-1", ["golf"]);
  assert.deepEqual(live(), ["golf", "skyline"]);
});

test("a repeated one-off search ends what no saved search has", async (t) => {
  const { run, live } = world(t);
  await run("adhoc-1", ["skyline", "golf"]);
  await run("adhoc-2", ["skyline"]);
  await run("adhoc-1", ["golf"]);
  assert.deepEqual(live(), ["golf"]);
});

test("new criteria end nothing on the next run, a new name keeps the record", async (t) => {
  const { searches, run, save, live } = world(t);
  const a = save("a");
  await run(a, ["skyline", "golf"]);
  const narrower: Criteria = { ...EMPTY_CRITERIA, text: "golf" };
  searches.update(a, "a", narrower);
  await run(a, ["golf"]);
  assert.deepEqual(live(), ["golf", "skyline"]);

  await run(a, ["golf", "supra"]);
  searches.update(a, "renamed", narrower);
  await run(a, ["golf"]);
  assert.deepEqual(live(), ["golf", "skyline"]);
});

test("a deleted search no longer keeps a car alive", async (t) => {
  const { searches, run, save, live } = world(t);
  const a = save("a");
  const b = save("b");
  await run(a, ["skyline", "golf"]);
  await run(b, ["skyline"]);
  searches.remove(b);
  await run(a, ["golf"]);
  assert.deepEqual(live(), ["golf"]);
});


test("an advert no search tracks ends after 14 days without a sighting, and returns when seen", async (t) => {
  const { run, save, live, forgetPairs, wait, endedCars } = world(t);
  const a = save("a");
  await run(a, ["skyline", "golf"]);
  forgetPairs();

  wait(13);
  await run(a, ["golf"]);
  assert.deepEqual(live(), ["golf", "skyline"], "13 days are not enough");

  wait(2);
  const later = await run(a, ["golf"]);
  assert.equal(later.delisted, 1);
  assert.deepEqual(live(), ["golf"]);
  assert.equal(endedCars(), 1);

  await run(a, ["golf", "skyline"]);
  assert.deepEqual(live(), ["golf", "skyline"]);
  assert.equal(endedCars(), 0);
});

test("the first run after an upgrade does not end an old advert it sees", async (t) => {
  const { run, save, live, forgetPairs, wait } = world(t);
  const a = save("a");
  await run(a, ["skyline", "golf"]);
  forgetPairs();
  wait(60);

  await run(a, ["skyline"]);
  assert.deepEqual(live(), ["skyline"]);
});

test("a deleted search leaves its adverts to end by age", async (t) => {
  const { searches, run, save, live, wait } = world(t);
  const a = save("a");
  const b = save("b");
  await run(b, ["skyline"]);
  searches.remove(b);
  wait(15);
  await run(a, ["golf"]);
  assert.deepEqual(live(), ["golf"]);
});

test("an advert that only a one-off search saw ends by age", async (t) => {
  const { run, save, live, wait, endedCars } = world(t);
  const a = save("a");
  await run("adhoc-1", ["skyline"]);

  wait(13);
  await run(a, ["golf"]);
  assert.deepEqual(live(), ["golf", "skyline"], "13 days are not enough");

  wait(2);
  const later = await run(a, ["golf"]);
  assert.equal(later.delisted, 1);
  assert.deepEqual(live(), ["golf"]);
  assert.equal(endedCars(), 1);
});

test("age ends no advert that a search tracks, nor one of another source", async (t) => {
  const { run, save, live, forgetPairs, wait } = world(t);
  const a = save("a");
  const b = save("b");
  await run(a, ["supra"], { id: "other" });
  forgetPairs();
  await run(b, ["skyline"]);
  wait(60);
  await run(a, ["golf"]);
  assert.deepEqual(live(), ["golf", "skyline", "supra"]);
});

test("an empty or incomplete run ends no untracked advert", async (t) => {
  const { run, save, live, forgetPairs, wait } = world(t);
  const a = save("a");
  await run(a, ["skyline"]);
  forgetPairs();
  wait(15);
  await run(a, []);
  assert.deepEqual(live(), ["skyline"]);
  await run(a, ["golf"], {
    parseList: () => ok({
      hasMore: true,
      listings: [{
        sourceListingId: "golf", url: "http://portal.invalid/golf", title: "golf",
        price: 20_000, currency: "EUR", photoUrls: [], attributes: CARS["golf"] ?? {},
      }],
    }),
  });
  assert.deepEqual(live(), ["golf", "skyline"]);
});
