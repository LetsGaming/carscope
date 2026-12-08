import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { EMPTY_CRITERIA, type RawListing, type SourceAdapter } from "@carscope/core";
import { openDatabase } from "../../apps/api/src/db/index.ts";
import { VehicleRepository } from "../../apps/api/src/repositories/vehicles.ts";
import { MarketService } from "../../apps/api/src/services/market.ts";

const DAY = 86_400_000;
const START = Date.parse("2026-09-01T10:00:00.000Z");
const adapter = (id: string): SourceAdapter =>
  ({ id, label: id, markets: ["DE"], minIntervalMs: 0 } as unknown as SourceAdapter);

function setup(t: { after: (fn: () => unknown) => void }) {
  const db: DatabaseSync = openDatabase(":memory:");
  t.after(() => db.close());
  const vehicles = new VehicleRepository(db);
  return { db, vehicles, market: new MarketService(vehicles) };
}

function see(vehicles: VehicleRepository, id: string, km: number, price: number, atMs: number): string {
  const at = new Date(atMs).toISOString();
  const raw: RawListing = {
    sourceListingId: id, url: `https://www.autoscout24.de/angebote/${id}`, title: "Nissan Skyline R34 GTT",
    price, currency: "EUR", photoUrls: [],
    attributes: { make: "Nissan", model: "Skyline", market: "DE", mileageKm: km, city: `Stadt${id}` },
  };
  const { vehicle } = vehicles.resolve(raw, adapter("autoscout24"), null, at, "DE");
  vehicles.upsertListing(vehicle.id, raw, adapter("autoscout24"), at);
  vehicles.recordPrice({
    vehicleId: vehicle.id, observedAt: at, sourceId: "autoscout24",
    amount: price, currency: "EUR", baseAmount: price, rate: 1,
  });
  return vehicle.id;
}

test("a price seen every few hours is stored as its first sighting and its last", (t) => {
  const { vehicles } = setup(t);
  let id = "";
  for (let i = 0; i < 100; i += 1) id = see(vehicles, "a", 100_000, 30_000, START + i * 3 * 3_600_000);

  const history = vehicles.priceHistory(id);
  assert.equal(history.length, 2);
  assert.equal(history[0]?.observedAt, new Date(START).toISOString(), "when the price was first seen");
  assert.equal(history[1]?.observedAt, new Date(START + 99 * 3 * 3_600_000).toISOString(), "when last confirmed");
});

test("every price change is kept, with the run of the old price closed", (t) => {
  const { vehicles } = setup(t);
  let id = "";
  for (let i = 0; i < 10; i += 1) id = see(vehicles, "a", 100_000, 30_000, START + i * DAY);
  for (let i = 10; i < 20; i += 1) id = see(vehicles, "a", 100_000, 28_000, START + i * DAY);
  id = see(vehicles, "a", 100_000, 30_000, START + 20 * DAY);

  assert.deepEqual(vehicles.priceHistory(id).map((p) => p.baseAmount), [30_000, 30_000, 28_000, 28_000, 30_000]);
});

test("a long-lived car does not outweigh short-lived ones in the monthly history", (t) => {
  const { vehicles, market } = setup(t);
  // One car at 25000 seen every 3 hours for 40 days; three cars at 40000 seen for a day each.
  for (let i = 0; i < 320; i += 1) see(vehicles, "long", 150_000, 25_000, START + i * 3 * 3_600_000);
  for (const [id, km] of [["b", 90_000], ["c", 95_000], ["d", 99_000]] as const) {
    see(vehicles, id, km, 40_000, START + 10 * DAY);
    see(vehicles, id, km, 40_000, START + 10 * DAY + 3_600_000);
  }

  const report = market.report(EMPTY_CRITERIA, 24);
  const september = report.series.find((p) => p.month === "2026-09");

  assert.equal(report.observationCount, 4, "four cars, not hundreds of sightings");
  assert.equal(september?.n, 4);
  assert.equal(Math.round(september?.p50 ?? 0), 40_000);
  assert.equal(report.confidence, 1, "four cars earn the lowest rating, not five stars");
});

/** One advert of the same car on `source`, put on `carId` when the car already exists. */
function advert(
  vehicles: VehicleRepository, source: string, price: number, atMs: number, carId?: string,
): string {
  const at = new Date(atMs).toISOString();
  const raw: RawListing = {
    sourceListingId: `${source}-car`, url: `https://example.test/${source}`, title: "Nissan Skyline R34 GTT",
    price, currency: "EUR", photoUrls: [],
    attributes: { make: "Nissan", model: "Skyline", market: "DE", mileageKm: 100_000, city: "Mainz" },
  };
  const id = carId ?? vehicles.resolve(raw, adapter(source), null, at, "DE").vehicle.id;
  vehicles.upsertListing(id, raw, adapter(source), at, "s");
  vehicles.recordPrice({
    vehicleId: id, observedAt: at, sourceId: source, amount: price, currency: "EUR", baseAmount: price, rate: 1,
  });
  return id;
}

/** What the list, the feed and the detail each say the car costs. */
function priced(vehicles: VehicleRepository, id: string) {
  const row = vehicles.search(EMPTY_CRITERIA, false).find((r) => r.id === id);
  const car = vehicles.findById(id);
  return {
    list: row?.current_price, listFirst: row?.first_price, listChanges: row?.price_changes,
    feed: vehicles.since(EMPTY_CRITERIA, 0, 10).items.find((r) => r.id === id)?.current_price,
    detail: car?.currentPrice.baseAmount, detailFirst: car?.firstPrice.baseAmount, detailChanges: car?.priceChangeCount,
  };
}

const steady = (price: number) => ({
  list: price, listFirst: price, listChanges: 0, feed: price, detail: price, detailFirst: price, detailChanges: 0,
});

for (const order of [["autoscout24", "kleinanzeigen"], ["kleinanzeigen", "autoscout24"]] as const) {
  test(`a car on two portals costs the cheaper price and never changed, ${order[1]} read last`, (t) => {
    const { vehicles } = setup(t);
    const price = { autoscout24: 40_000, kleinanzeigen: 41_000 };
    let id: string | undefined;
    for (let run = 0; run < 3; run += 1) {
      for (const [i, source] of order.entries()) id = advert(vehicles, source, price[source], START + run * DAY + i, id);
    }
    assert.ok(id);
    assert.deepEqual(priced(vehicles, id), steady(40_000));
  });
}

test("when the cheaper advert ends, the car costs what the live one asks", (t) => {
  const { vehicles } = setup(t);
  const id = advert(vehicles, "autoscout24", 40_000, START);
  advert(vehicles, "kleinanzeigen", 41_000, START + 1, id);
  const later = new Date(START + DAY).toISOString();

  vehicles.markDelisted("autoscout24", "s", [], later, later);

  assert.equal(priced(vehicles, id).list, 41_000);
  assert.equal(priced(vehicles, id).detail, 41_000);
  assert.equal(vehicles.search({ ...EMPTY_CRITERIA, priceEur: { min: null, max: 40_500 } }, false).length, 0);

  vehicles.markDelisted("kleinanzeigen", "s", [], later, new Date(START + 2 * DAY).toISOString());
  assert.equal(priced(vehicles, id).list, 40_000, "an ended car: the lowest of all its sources");
  assert.equal(priced(vehicles, id).detail, 40_000);
});

test("a drop in one portal counts once", (t) => {
  const { vehicles } = setup(t);
  const id = advert(vehicles, "autoscout24", 40_000, START);
  advert(vehicles, "kleinanzeigen", 41_000, START + 1, id);
  advert(vehicles, "kleinanzeigen", 39_000, START + DAY, id);
  advert(vehicles, "autoscout24", 40_000, START + DAY + 1, id);

  assert.deepEqual(priced(vehicles, id), {
    list: 39_000, listFirst: 41_000, listChanges: 1, feed: 39_000,
    detail: 39_000, detailFirst: 41_000, detailChanges: 1,
  });
});

test("a placeholder from one portal is not the cheapest price of a car with a real one", (t) => {
  const { vehicles } = setup(t);
  const id = advert(vehicles, "kleinanzeigen", 1, START);
  advert(vehicles, "autoscout24", 40_000, START + 1, id);

  assert.deepEqual(priced(vehicles, id), steady(40_000));
});

test("the monthly history takes the cheapest advert that was live, whichever ran last", (t) => {
  const { vehicles, market } = setup(t);
  const id = advert(vehicles, "autoscout24", 40_000, START);
  advert(vehicles, "kleinanzeigen", 41_000, START + 1, id);
  // Seen again as a known advert, which moves the car's last sighting past both prices.
  advert(vehicles, "kleinanzeigen", 41_000, START + DAY);

  assert.equal(market.report(EMPTY_CRITERIA, 24).series.find((p) => p.month === "2026-09")?.p50, 40_000);
});

const iso = (atMs: number): string => new Date(atMs).toISOString();
const changedAt = (market: MarketService): string | null | undefined =>
  market.priced(EMPTY_CRITERIA, false)[0]?.priceChangedAt;

test("a car says when it was first seen and has no price change until the price moves", (t) => {
  const { vehicles, market } = setup(t);
  advert(vehicles, "autoscout24", 40_000, START);
  advert(vehicles, "autoscout24", 40_000, START + DAY);

  const [car] = market.priced(EMPTY_CRITERIA, false);
  assert.equal(car?.firstSeenAt, iso(START));
  assert.equal(car?.priceChangedAt, null);
});

test("the price change dates from when the new price was first seen, not last confirmed", (t) => {
  const { vehicles, market } = setup(t);
  advert(vehicles, "autoscout24", 40_000, START);
  for (const day of [1, 2, 3]) advert(vehicles, "autoscout24", 38_000, START + day * DAY);

  assert.equal(changedAt(market), iso(START + DAY));
});

test("another portal running, or changing a price that is not shown, changes nothing", (t) => {
  const { vehicles, market } = setup(t);
  const id = advert(vehicles, "autoscout24", 40_000, START);
  advert(vehicles, "kleinanzeigen", 41_000, START + DAY, id);
  advert(vehicles, "kleinanzeigen", 43_000, START + 2 * DAY, id);
  advert(vehicles, "autoscout24", 40_000, START + 3 * DAY, id);

  assert.equal(changedAt(market), null);
});

test("a cheaper advert joining changes the shown price, and so does its end", (t) => {
  const { vehicles, market } = setup(t);
  const id = advert(vehicles, "autoscout24", 40_000, START);
  advert(vehicles, "kleinanzeigen", 39_000, START + DAY, id);
  assert.equal(changedAt(market), iso(START + DAY));

  const later = iso(START + 2 * DAY);
  vehicles.markDelisted("kleinanzeigen", "s", [], later, later);

  assert.equal(changedAt(market), later);
});

test("a moving exchange rate is not a price change", (t) => {
  const { vehicles, market } = setup(t);
  const id = advert(vehicles, "autoscout24", 40_000, START);
  for (const [day, rate] of [[1, 1.05], [2, 1.06], [3, 1.07]] as const) {
    vehicles.recordPrice({
      vehicleId: id, observedAt: iso(START + day * DAY), sourceId: "tutti",
      amount: 30_000, currency: "CHF", baseAmount: Math.round(30_000 * rate), rate,
    });
  }

  assert.equal(changedAt(market), iso(START + DAY), "only the cheaper advert appearing");
});

test("a placeholder price before the real one is not a change", (t) => {
  const { vehicles, market } = setup(t);
  advert(vehicles, "autoscout24", 1, START);
  advert(vehicles, "autoscout24", 40_000, START + DAY);

  assert.equal(changedAt(market), null);
});
