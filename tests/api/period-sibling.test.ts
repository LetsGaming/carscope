import { test } from "node:test";
import assert from "node:assert/strict";
import { CURRENCY, emptyCriteria, holdReason, type RawListing } from "@carscope/core";
import { autoScout24 } from "@carscope/collector";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";

const config = loadConfig({
  DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock", COLLECT_STORE_PHOTOS: "false",
});

const skyline = (id: string, variant: string, registered: string): RawListing => ({
  sourceListingId: id, url: `https://www.autoscout24.de/angebote/${id}`, title: `Nissan Skyline ${variant}`.trim(),
  price: 40_000 + Number(id), currency: CURRENCY.eur, photoUrls: [],
  attributes: { make: "Nissan", model: "Skyline", variant, firstRegistration: registered, mileageKm: 100_000 + Number(id) * 5_000, market: "DE" },
});

test("a car that names another generation is not pulled in by the years of the searched one", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const cars = [
    skyline("1", "R34 GTT", "1998-06"), skyline("2", "R34 GT-R", "1999-03"), skyline("3", "R34 25GT", "2000-01"),
    skyline("4", "R34 GTT", "2001-05"), skyline("5", "GT-R V-Spec", "1999-09"), skyline("6", "R33 GTS-T", "1998-02"),
    skyline("7", "R32 GT-R", "1990-04"), skyline("8", "R32 GTS", "1992-04"), skyline("9", "350GT", "2008-04"),
  ];
  for (const raw of cars) {
    const { vehicle } = app.vehicles.resolve(raw, autoScout24, null, "2026-12-01T00:00:00.000Z", "DE");
    app.vehicles.upsertListing(vehicle.id, raw, autoScout24, "2026-12-01T00:00:00.000Z", "s");
    app.vehicles.recordPrice({
      vehicleId: vehicle.id, observedAt: "2026-12-01T00:00:00.000Z", amount: raw.price,
      currency: CURRENCY.eur, baseAmount: raw.price, rate: 1, sourceId: autoScout24.id,
    });
  }

  const listed = app.vehicles.search({ ...emptyCriteria(), text: "Nissan Skyline R34" }, true).map((row) => row.variant).sort();

  assert.ok(listed.includes("GT-R V-Spec"), "an R34 whose seller never wrote the code is still found by its year");
  assert.ok(!listed.includes("R33 GTS-T"), "the R33 says what it is");
  assert.equal(listed.length, 5);
});

test("an advert that opens with being on the search for a car is a buyer's advert", () => {
  const wanted = holdReason({
    titles: ["Auf dem Suche Nissan Skyline R34 GTT"], urls: [], description: null, make: "Nissan", model: "Skyline", priceBase: 25_000,
  });
  assert.equal(wanted, "wanted");
});
