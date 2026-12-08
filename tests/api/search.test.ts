import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_CRITERIA } from "@carscope/core";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { finish, ownerHeaders } from "./helpers.ts";

const config = loadConfig({
  DATABASE_FILE: ":memory:", LOG_LEVEL: "silent",
  COLLECT_ENABLED_SOURCES: "mock", COLLECT_STORE_PHOTOS: "false",
});

async function seeded(t: { after: (fn: () => unknown) => void }) {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const id = (await app.inject({
    method: "POST", headers: ownerHeaders(app), url: "/api/searches",
    payload: { name: "R34", criteria: EMPTY_CRITERIA },
  })).json<{ id: string }>().id;
  await app.inject({ method: "POST", headers: ownerHeaders(app), url: `/api/searches/${id}/collect` });
  await finish(app);
  return { app, id };
}

test("searching needs no saved search", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());

  // Nothing saved, nothing collected: the endpoint answers rather than 404s.
  const empty = await app.inject({ url: "/api/vehicles?text=Nissan" });
  assert.equal(empty.statusCode, 200);
  assert.deepEqual(empty.json(), []);

  const market = await app.inject({ url: "/api/market?text=Nissan" });
  assert.equal(market.statusCode, 200);
  assert.equal(market.json<{ observationCount: number }>().observationCount, 0);
});

test("free text narrows the corpus", async (t) => {
  const { app } = await seeded(t);

  const all = await app.inject({ url: "/api/vehicles" });
  assert.equal(all.json<unknown[]>().length, 3);

  const hit = await app.inject({ url: "/api/vehicles?text=Skyline" });
  assert.equal(hit.json<unknown[]>().length, 3);

  const miss = await app.inject({ url: "/api/vehicles?text=Kadett" });
  assert.equal(miss.json<unknown[]>().length, 0);
});

test("range filters apply server side", async (t) => {
  const { app } = await seeded(t);

  const cheap = await app.inject({ url: "/api/vehicles?priceMax=35000" });
  assert.deepEqual(cheap.json<{ price: number }[]>().map((v) => v.price), [34_900]);

  const lowKm = await app.inject({ url: "/api/vehicles?kmMax=100000" });
  assert.equal(lowKm.json<unknown[]>().length, 1);

  const strong = await app.inject({ url: "/api/vehicles?psMin=200" });
  assert.equal(strong.json<{ powerW: number }[]>().length, 1, "PS is compared in watts");

  const automatics = await app.inject({ url: "/api/vehicles?gearbox=automatic" });
  assert.equal(automatics.json<unknown[]>().length, 1);
});

test("an inverted range on a search is a 400, not an empty list", async (t) => {
  const { app } = await seeded(t);
  const res = await app.inject({ url: "/api/vehicles?priceMin=50000&priceMax=10000" });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json<{ error: string }>().error, "invalid");
});

test("results carry the fields the list view renders", async (t) => {
  const { app } = await seeded(t);
  const rows = (await app.inject({ url: "/api/vehicles" })).json<{
    id: string; price: number; firstPrice: number; vsMedian: number | null;
    sources: string[]; daysListed: number; photoCount: number; url: string;
  }[]>();

  for (const r of rows) {
    assert.ok(r.id.length > 0);
    assert.ok(r.price > 0);
    assert.equal(r.firstPrice, r.price, "one observation means no change yet");
    assert.deepEqual(r.sources, ["mock"]);
    assert.ok(Number.isInteger(r.daysListed));
    assert.ok(r.url.startsWith("https://"));
  }
  assert.ok(rows.length < 5 && rows.every((r) => r.vsMedian === null), "too few cars to compare with");
});

test("a saved search resolves to its own criteria", async (t) => {
  const { app } = await seeded(t);
  const saved = (await app.inject({
    method: "POST", headers: ownerHeaders(app), url: "/api/searches",
    payload: { name: "Nur günstig", criteria: { ...EMPTY_CRITERIA, priceEur: { min: null, max: 35_000 } } },
  })).json<{ id: string }>();

  const scoped = await app.inject({ url: `/api/searches/${saved.id}/vehicles` });
  assert.deepEqual(scoped.json<{ price: number }[]>().map((v) => v.price), [34_900]);
});

test("saving a search preserves nulls instead of coercing them to zero", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());

  const created = await app.inject({
    method: "POST", headers: ownerHeaders(app), url: "/api/searches",
    payload: {
      name: "R34",
      criteria: { ...EMPTY_CRITERIA, make: null, priceEur: { min: 25_000, max: null } },
    },
  });
  assert.equal(created.statusCode, 201);

  const stored = created.json<{ id: string; criteria: typeof EMPTY_CRITERIA }>();
  // Ajv's default coerceTypes turns null into 0 on an `integer | null` union,
  // which silently rewrote every saved search into "price between 0 and 0".
  assert.equal(stored.criteria.priceEur.max, null, "an open upper bound stays open");
  assert.equal(stored.criteria.mileageKm.min, null);
  assert.equal(stored.criteria.make, null, "an absent make stays absent, not an empty string");

  const roundTrip = (await app.inject({ url: "/api/searches" }))
    .json<{ criteria: typeof EMPTY_CRITERIA }[]>()[0];
  assert.equal(roundTrip?.criteria.registrationYear.max, null);
});

test("a saved search with an open bound still matches", async (t) => {
  const { app } = await seeded(t);
  const saved = (await app.inject({
    method: "POST", headers: ownerHeaders(app), url: "/api/searches",
    payload: { name: "offen", criteria: { ...EMPTY_CRITERIA, priceEur: { min: 30_000, max: null } } },
  })).json<{ id: string }>();

  const rows = await app.inject({ url: `/api/searches/${saved.id}/vehicles` });
  assert.equal(rows.json<unknown[]>().length, 3, "an open upper bound must not exclude everything");
});

test("a search text over eight words is refused", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const words = (n: number): string => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
  const market = (n: number) => app.inject({ url: `/api/market?text=${encodeURIComponent(words(n))}` });
  const save = (criteria: object) => app.inject({
    method: "POST", headers: ownerHeaders(app), url: "/api/searches",
    payload: { name: "lang", criteria: { ...EMPTY_CRITERIA, ...criteria } },
  });

  assert.equal((await market(9)).statusCode, 400);
  assert.equal((await market(8)).statusCode, 200);
  assert.equal((await save({ text: words(9) })).statusCode, 400);
  assert.equal((await save({ make: "Alfa Romeo", model: "Giulia", text: words(6) })).statusCode, 400);
});

test("the car page gets one price per advert and says when the car ended", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const day = (n: number): string => new Date(Date.UTC(2026, 0, n)).toISOString();
  const car = app.db.prepare(`
    INSERT INTO vehicles (id, make, model, market, identity_key, first_listed_at, first_seen_at, last_seen_at, delisted_at)
    VALUES (?, 'Nissan', 'Skyline', 'DE', 'k', ?, ?, ?, ?)
  `);
  const advert = app.db.prepare(`
    INSERT INTO listings (id, vehicle_id, source_id, source_listing_id, url, title, first_seen_at, last_seen_at, delisted_at)
    VALUES (?, ?, ?, ?, 'u', 'advert', ?, ?, ?)
  `);
  const price = app.db.prepare(`
    INSERT INTO price_snapshots (vehicle_id, observed_at, source_id, amount, currency, base_amount, rate)
    VALUES (?, ?, ?, ?, 'EUR', ?, 1)
  `);
  const add = (id: string, source: string, ended: string | null, amounts: readonly number[]): void => {
    advert.run(`${id}-${source}`, id, source, `${id}-${source}`, day(5), day(20), ended);
    amounts.forEach((amount, i) => price.run(id, day(5 + i), source, amount, amount));
  };
  car.run("live", day(1), day(5), day(20), null);
  add("live", "a", null, [30_000, 29_000]);
  add("live", "b", null, [31_000]);
  add("live", "c", day(10), [20_000]);
  add("live", "d", null, []);
  car.run("ended", null, day(5), day(20), day(20));
  add("ended", "a", day(20), [15_000]);

  interface Detail {
    delistedAt: string | null; daysListed: number; currentPrice: { baseAmount: number };
    listings: { sourceId: string; price: number | null }[];
  }
  const live = (await app.inject({ url: "/api/vehicles/live" })).json<Detail>();
  assert.equal(live.delistedAt, null);
  assert.equal(live.daysListed, 19, "counted from the date the portal states, as in the list");
  assert.equal(live.currentPrice.baseAmount, 29_000);
  assert.deepEqual(
    Object.fromEntries(live.listings.map((l) => [l.sourceId, l.price])),
    { a: 29_000, b: 31_000, c: 20_000, d: null },
  );

  const ended = (await app.inject({ url: "/api/vehicles/ended" })).json<Detail>();
  assert.equal(ended.delistedAt, day(20));
  assert.equal(ended.listings[0]?.price, 15_000);
});
