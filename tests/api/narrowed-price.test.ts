import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_CRITERIA, type Criteria } from "@carscope/core";
import { openDatabase } from "../../apps/api/src/db/index.ts";
import { VehicleRepository } from "../../apps/api/src/repositories/vehicles.ts";

const at = (hour: number): string => new Date(Date.UTC(2026, 0, 1, hour)).toISOString();
const CARS = 60;

/** Cars on one or two portals, some ended, some held, some with a placeholder price. */
function filled(t: { after: (fn: () => unknown) => void }): VehicleRepository {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const car = db.prepare(`
    INSERT INTO vehicles (id, make, model, market, identity_key, mileage_km, first_seen_at, last_seen_at, delisted_at, held_reason)
    VALUES (?, 'Nissan', ?, ?, 'k', ?, ?, ?, ?, ?)
  `);
  const advert = db.prepare(`
    INSERT INTO listings (id, vehicle_id, source_id, source_listing_id, url, title, first_seen_at, last_seen_at, delisted_at)
    VALUES (?, ?, ?, ?, 'u', 'advert', ?, ?, ?)
  `);
  const price = db.prepare(`
    INSERT INTO price_snapshots (vehicle_id, observed_at, source_id, amount, currency, base_amount, rate)
    VALUES (?, ?, ?, ?, 'EUR', ?, 1)
  `);
  for (let i = 0; i < CARS; i += 1) {
    const id = `car${String(i)}`;
    const ended = i % 4 === 0 ? at(i + 50) : null;
    car.run(id, i % 3 === 0 ? "Silvia" : "Skyline", i % 2 === 0 ? "DE" : "AT", i * 3_000,
      at(i), at(i + 40), ended, i % 11 === 0 ? "placeholder_price" : null);
    const sources = i % 5 === 0 ? ["a", "b"] : ["a"];
    for (const s of sources) {
      advert.run(`${id}-${s}`, id, s, `${id}-${s}`, at(i), at(i + 40), s === "b" && i % 10 === 0 ? at(i + 30) : ended);
    }
    for (let k = 0; k < 6; k += 1) {
      const amount = i % 13 === 0 && k % 2 === 0 ? 1 : 10_000 + ((i * 700 + k * 900) % 30_000);
      price.run(id, at(i + k), sources[k % sources.length] ?? "a", amount, amount);
    }
  }
  return new VehicleRepository(db);
}

const CASES: readonly Partial<Criteria>[] = [
  {},
  { text: "Nissan Silvia" },
  { markets: ["AT"], mileageKm: { min: 20_000, max: 120_000 } },
  { priceEur: { min: 15_000, max: 30_000 } },
  { text: "Nissan Skyline", priceEur: { min: null, max: 25_000 } },
];

test("a narrowed query prices each car as the car on its own does", (t) => {
  const vehicles = filled(t);
  for (const activeOnly of [true, false]) {
    for (const over of CASES) {
      const criteria = { ...EMPTY_CRITERIA, ...over };
      const { min, max } = criteria.priceEur;
      const expected = vehicles.vehicleIds().flatMap((id) => {
        const car = vehicles.findById(id);
        if (car === null || !vehicles.isVisible(id)) return [];
        const amount = car.currentPrice.baseAmount;
        const matches = (!activeOnly || Number(id.slice(3)) % 4 !== 0)
          && (criteria.text !== "Nissan Silvia" || car.model === "Silvia")
          && (criteria.text !== "Nissan Skyline" || car.model === "Skyline")
          && (criteria.markets.length === 0 || criteria.markets.includes(car.market))
          && (criteria.mileageKm.min === null || (car.mileageKm ?? 0) >= criteria.mileageKm.min)
          && (criteria.mileageKm.max === null || (car.mileageKm ?? 0) <= criteria.mileageKm.max)
          && (min === null || amount >= min) && (max === null || amount <= max);
        return matches ? [[id, amount, car.firstPrice.baseAmount, car.priceChangeCount]] : [];
      });
      const found = vehicles.search(criteria, activeOnly)
        .map((r) => [r.id, r.current_price, r.first_price, r.price_changes]);
      const label = `${JSON.stringify(over)} active=${String(activeOnly)}`;
      assert.ok(expected.length > 0, label);
      assert.deepEqual(found.sort(), expected.sort(), label);

      if (!activeOnly) continue;
      const fed: [string, number][] = [];
      let cursor: number | null = 0;
      while (cursor !== null) {
        const page: ReturnType<VehicleRepository["since"]> = vehicles.since(criteria, cursor, 7);
        fed.push(...page.items.map((r): [string, number] => [r.id, r.current_price]));
        cursor = page.nextCursor;
      }
      assert.deepEqual(fed.sort(), expected.map(([id, amount]) => [id, amount]).sort(), `feed ${label}`);
    }
  }
});
