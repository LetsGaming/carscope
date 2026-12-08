import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { EMPTY_CRITERIA } from "@carscope/core";
import { mock } from "@carscope/collector";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig, OFFLINE_MARKER } from "../../apps/api/src/config.ts";
import { ownerHeaders } from "./helpers.ts";

async function start(t: TestContext, env: NodeJS.ProcessEnv = {}): Promise<FastifyInstance> {
  const app = await build({
    config: loadConfig({
      DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock",
      COLLECT_BROWSER: "never", ...env,
    }),
    withScheduler: false,
  });
  t.after(async () => {
    await app.collectionIdle();
    await app.close();
  });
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

test("a removed or held car is 404 for a visitor and visible to the owner", async (t) => {
  const app = await start(t);
  const shown = addCar(app, "1", 30_000);
  const removed = addCar(app, "5", 40_000);
  const held = addCar(app, "9", 1);
  app.vehicles.hide(removed, new Date().toISOString());
  const owner = ownerHeaders(app);

  for (const suffix of ["", "/prices"]) {
    assert.equal((await app.inject({ url: `/api/vehicles/${shown}${suffix}` })).statusCode, 200);
    for (const id of [removed, held]) {
      const url = `/api/vehicles/${id}${suffix}`;
      assert.equal((await app.inject({ url })).statusCode, 404, url);
      assert.equal((await app.inject({ url, headers: owner })).statusCode, 200, url);
    }
  }
});

test("any window length gives a market report", async (t) => {
  const app = await start(t);
  for (const months of ["-5", "0", "121", "100000000", "9".repeat(200)]) {
    assert.equal((await app.inject({ url: `/api/market?months=${months}` })).statusCode, 200, months);
  }
});

test("a database marked offline never reaches a portal", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "carscope-offline-"));
  writeFileSync(join(dir, OFFLINE_MARKER), "");
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    asked.push(String(input));
    return new Response("", { status: 503 });
  });
  const app = await start(t, {
    DATA_DIR: dir, DATABASE_FILE: join(dir, "carscope.sqlite"), COLLECT_MIN_HOST_INTERVAL_MS: "1",
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const adapter of app.adapters) app.sourceSettings.setEnabled(adapter.id, true);

  app.startCollection({ id: "s", name: "s", criteria: { ...EMPTY_CRITERIA, make: "Nissan", model: "Skyline" } }, true);
  await app.collectionIdle();

  assert.deepEqual(asked, []);
  assert.equal(app.currentJob()?.runs.length, app.adapters.length);
  assert.equal(app.currentJob()?.runs.find((r) => r.sourceId === "mock")?.status, "ok");
});
