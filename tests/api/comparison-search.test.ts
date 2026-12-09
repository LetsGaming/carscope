import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { EMPTY_CRITERIA, type Criteria } from "@carscope/core";
import { mock } from "@carscope/collector";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { ownerHeaders } from "./helpers.ts";

async function start(t: TestContext): Promise<FastifyInstance> {
  const app = await build({
    config: loadConfig({
      DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock", COLLECT_BROWSER: "never",
    }),
    withScheduler: false,
  });
  t.after(() => app.close());
  return app;
}

function addCar(app: FastifyInstance, id: string, price: number): string {
  const raw = {
    sourceListingId: id, url: `https://mock.local/${id}`, title: `Nissan Skyline ${id}`,
    price, currency: "EUR" as const, photoUrls: [],
    attributes: { make: "Nissan", model: "Skyline", market: "DE" as const, mileageKm: 10_000 * Number(id) },
  };
  const at = new Date().toISOString();
  const { vehicle } = app.vehicles.resolve(raw, mock, null, at, "DE");
  app.vehicles.upsertListing(vehicle.id, raw, mock, at);
  app.vehicles.recordPrice({
    vehicleId: vehicle.id, observedAt: at, sourceId: "mock",
    amount: price, currency: "EUR", baseAmount: price, rate: 1,
  });
  return vehicle.id;
}

const skyline: Criteria = { ...EMPTY_CRITERIA, make: "Nissan", model: "Skyline" };

const named = async (app: FastifyInstance, id: string, headers = {}): Promise<unknown> => {
  const res = await app.inject({ url: `/api/vehicles/${id}`, headers });
  assert.equal(res.statusCode, 200);
  return res.json<{ comparisonSearch: unknown }>().comparisonSearch;
};

test("a car names the first saved search in list order whose results hold it", async (t) => {
  const app = await start(t);
  const car = addCar(app, "1", 30_000);
  assert.equal(await named(app, car), null);

  app.searches.create("A: andere Marke", { ...EMPTY_CRITERIA, make: "Toyota", model: "Supra" });
  app.searches.create("B: zu billig", { ...skyline, priceEur: { min: null, max: 20_000 } });
  assert.equal(await named(app, car), null);

  app.searches.create("D: auch", skyline);
  const first = app.searches.create("C: mit Ort", { ...skyline, postalCode: "89073", radiusKm: 50 });

  assert.deepEqual(await named(app, car), { id: first.id, name: first.name });
  assert.deepEqual(await named(app, car, ownerHeaders(app)), { id: first.id, name: first.name });
});

test("a held or removed car stays 404 for a visitor and is in no search", async (t) => {
  const app = await start(t);
  app.searches.create("Skyline", skyline);
  const held = addCar(app, "9", 1);
  const removed = addCar(app, "5", 40_000);
  app.vehicles.hide(removed, new Date().toISOString());
  for (const id of [held, removed]) {
    assert.equal((await app.inject({ url: `/api/vehicles/${id}` })).statusCode, 404);
    assert.equal(await named(app, id, ownerHeaders(app)), null);
  }
});
