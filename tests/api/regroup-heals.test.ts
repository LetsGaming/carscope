import { test } from "node:test";
import assert from "node:assert/strict";
import { CURRENCY, type RawListing } from "@carscope/core";
import { autoScout24, kleinanzeigen } from "@carscope/collector";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";

const config = loadConfig({
  DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock", COLLECT_STORE_PHOTOS: "false",
});
const AT = "2026-12-01T10:00:00.000Z";

const advert = (id: string, price: number, km: number, city: string, postalCode: string): RawListing => ({
  sourceListingId: id, url: `https://x.invalid/${id}`, title: `Nissan Skyline R34 GTT ${city}`, price,
  currency: CURRENCY.eur, photoUrls: [],
  attributes: { make: "Nissan", model: "Skyline", mileageKm: km, firstRegistration: "1999-03", gearbox: "manual", city, postalCode },
});

test("two cars that were once stored as one come apart again, each with its own advert and price", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const store = (raw: RawListing, adapter: typeof autoScout24): string => {
    const { vehicle } = app.vehicles.resolve(raw, adapter, null, AT, "DE");
    app.vehicles.upsertListing(vehicle.id, raw, adapter, AT, "s", "DE");
    app.vehicles.recordPrice({
      vehicleId: vehicle.id, observedAt: AT, amount: raw.price, currency: CURRENCY.eur,
      baseAmount: raw.price, rate: 1, sourceId: adapter.id, sourceListingId: raw.sourceListingId,
    });
    return vehicle.id;
  };

  const potsdam = store(advert("a", 49_999, 118_000, "Potsdam", "14480"), autoScout24);
  const lennestadt = store(advert("b", 44_900, 86_933, "Lennestadt", "57368"), kleinanzeigen);
  assert.notEqual(potsdam, lennestadt);

  // What an old rule did: both adverts on one car, which then showed the wrong price and place.
  app.vehicles.mergeInto(potsdam, lennestadt);
  assert.equal(app.vehicles.findById(potsdam)?.listings.length, 2);

  assert.deepEqual(app.vehicles.regroup(), { merged: 0, split: 1 });

  const first = app.vehicles.findById(potsdam);
  assert.deepEqual(first?.listings.map((l) => l.sourceListingId), ["a"]);
  assert.equal(first?.mileageKm, 118_000);
  const rows = app.vehicles.search({ make: null, model: null, text: "Nissan Skyline", priceEur: { min: null, max: null },
    mileageKm: { min: null, max: null }, registrationYear: { min: null, max: null }, powerPs: { min: null, max: null },
    fuel: null, gearbox: null, sellerType: null, bodyStyle: null, excludeDamaged: false, markets: [], postalCode: null, radiusKm: null }, true);
  assert.deepEqual(rows.map((r) => [r.city, r.current_price, r.mileage_km]).sort(), [
    ["Lennestadt", 44_900, 86_933], ["Potsdam", 49_999, 118_000],
  ]);

  assert.deepEqual(app.vehicles.regroup(), { merged: 0, split: 0 }, "a second pass finds nothing left to do");
});
