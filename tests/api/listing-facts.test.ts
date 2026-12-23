import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { CURRENCY, type RawListing } from "@carscope/core";
import { autoScout24, kleinanzeigen } from "@carscope/collector";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { allRows, type SqlRow } from "../../apps/api/src/db/index.ts";

const config = loadConfig({
  DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock", COLLECT_STORE_PHOTOS: "false",
});
const AT = "2026-12-01T10:00:00.000Z";

interface FactRow extends SqlRow {
  source_listing_id: string; mileage_km: number | null; first_registration: string | null;
  city: string | null; gearbox: string | null; price_base: number; inherited: number; market: string;
}

const advert = (id: string, price: number, attributes: RawListing["attributes"]): RawListing => ({
  sourceListingId: id, url: `https://x.invalid/${id}`, title: "Nissan Skyline R34 GTT", price,
  currency: CURRENCY.eur, photoUrls: [], attributes: { make: "Nissan", model: "Skyline", ...attributes },
});

test("each advert keeps what it states itself, whatever its car has gathered from the others", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const facts = (): FactRow[] => allRows<FactRow>(app.db.prepare(`
    SELECT l.source_listing_id, f.mileage_km, f.first_registration, f.city, f.gearbox, f.price_base, f.inherited, f.market
    FROM listing_facts f JOIN listings l ON l.id = f.listing_id ORDER BY l.source_listing_id
  `));
  const store = (raw: RawListing, adapter: typeof autoScout24): string => {
    const { vehicle } = app.vehicles.resolve(raw, adapter, null, AT, "DE");
    app.vehicles.upsertListing(vehicle.id, raw, adapter, AT, "s", "DE");
    app.vehicles.recordPrice({
      vehicleId: vehicle.id, observedAt: AT, amount: raw.price, currency: CURRENCY.eur,
      baseAmount: raw.price, rate: 1, sourceId: adapter.id, sourceListingId: raw.sourceListingId,
    });
    return vehicle.id;
  };

  const portal = advert("a", 44_900, { mileageKm: 86_933, firstRegistration: "1998-06", gearbox: "manual", city: "Rodenbach", postalCode: "63517" });
  const classified = advert("b", 44_900, { mileageKm: 86_933, firstRegistration: "1998", city: "Rodenbach", postalCode: "63517" });
  assert.equal(store(portal, autoScout24), store(classified, kleinanzeigen), "one car, advertised twice");

  assert.deepEqual(facts().map((f) => ({ ...f })), [
    { source_listing_id: "a", mileage_km: 86_933, first_registration: "1998-06", city: "Rodenbach", gearbox: "manual", price_base: 44_900, inherited: 0, market: "DE" },
    { source_listing_id: "b", mileage_km: 86_933, first_registration: "1998", city: "Rodenbach", gearbox: null, price_base: 44_900, inherited: 0, market: "DE" },
  ]);

  store({ ...classified, price: 43_500, attributes: { ...classified.attributes, mileageKm: 87_100 } }, kleinanzeigen);
  const later = facts();
  assert.equal(later[1]?.price_base, 43_500, "the advert's own price moved");
  assert.equal(later[1]?.mileage_km, 87_100);
  assert.equal(later[0]?.price_base, 44_900, "the other advert's price did not");
});

test("the adverts that existed before get their car's facts, marked as inherited", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE vehicles (id TEXT PRIMARY KEY, make TEXT, model TEXT, variant TEXT, first_registration TEXT, mileage_km INTEGER,
      power_w INTEGER, gearbox TEXT, seller_type TEXT, seller_name TEXT, market TEXT, postal_code TEXT, city TEXT);
    CREATE TABLE listings (id TEXT PRIMARY KEY, vehicle_id TEXT, source_id TEXT, source_listing_id TEXT, last_seen_at TEXT);
    CREATE TABLE price_snapshots (vehicle_id TEXT, observed_at TEXT, source_id TEXT, base_amount INTEGER);
    INSERT INTO vehicles VALUES ('v', 'Nissan', 'Skyline', 'R34 GTT', '1998-06', 86933, 206000, 'manual', 'private', NULL, 'DE', '63517', 'Rodenbach');
    INSERT INTO listings VALUES ('l1', 'v', 'autoscout24', 'a', '2026-11-01'), ('l2', 'v', 'kleinanzeigen', 'b', '2026-11-02');
    INSERT INTO price_snapshots VALUES ('v', '2026-10-01', 'autoscout24', 45900), ('v', '2026-11-01', 'autoscout24', 44900), ('v', '2026-11-02', 'kleinanzeigen', 43900);
  `);
  db.exec(readFileSync(new URL("../../apps/api/src/db/migrations/012_listing_facts.sql", import.meta.url), "utf8"));

  const rows = db.prepare("SELECT listing_id, mileage_km, price_base, price_at, inherited FROM listing_facts ORDER BY listing_id").all();
  assert.deepEqual(rows.map((r) => ({ ...r })), [
    { listing_id: "l1", mileage_km: 86_933, price_base: 44_900, price_at: "2026-11-01", inherited: 1 },
    { listing_id: "l2", mileage_km: 86_933, price_base: 43_900, price_at: "2026-11-02", inherited: 1 },
  ]);
});
