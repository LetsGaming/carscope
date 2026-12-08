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

async function collected(t: { after: (fn: () => unknown) => void }) {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const id = (await app.inject({
    method: "POST", headers: ownerHeaders(app), url: "/api/searches",
    payload: { name: "R34", criteria: EMPTY_CRITERIA },
  })).json<{ id: string }>().id;
  await app.inject({ method: "POST", headers: ownerHeaders(app), url: `/api/searches/${id}/collect` });
  await finish(app);
  return app;
}

interface Report { activeCount: number; excludedByText: number }

/**
 * Collecting is broader than searching on purpose: the collector verifies only
 * the make and model, so a search for "Nissan Skyline R34" stores every Skyline
 * the portal returned, and the query then requires every word. The gap between
 * the two used to be invisible, and looked like cars going missing.
 */
test("the report says how many stored cars the search text excludes", async (t) => {
  const app = await collected(t);

  const all = (await app.inject({ url: "/api/market" })).json<Report>();
  assert.ok(all.activeCount > 0, "the mock source stored something");
  assert.equal(all.excludedByText, 0, "no text, nothing excluded by it");

  const narrowed = (await app.inject({
    url: "/api/market?text=Nissan+Skyline+Zzz",
  })).json<Report>();
  const shown = (await app.inject({
    url: "/api/vehicles?text=Nissan+Skyline+Zzz&active=true",
  })).json<unknown[]>();

  assert.equal(narrowed.activeCount, shown.length, "the count matches the list");
  assert.equal(
    narrowed.activeCount + narrowed.excludedByText,
    all.activeCount,
    "shown plus excluded accounts for everything collected",
  );
  assert.ok(narrowed.excludedByText > 0, "a word no listing carries excludes cars");
});

test("a search text every stored car matches excludes none", async (t) => {
  const app = await collected(t);

  const report = (await app.inject({ url: "/api/market?text=Nissan" })).json<Report>();
  const all = (await app.inject({ url: "/api/market" })).json<Report>();

  assert.equal(report.activeCount, all.activeCount);
  assert.equal(report.excludedByText, 0);
});

test("each saved search reports its own count of cars", async (t) => {
  const app = await collected(t);
  await app.inject({
    method: "POST", headers: ownerHeaders(app), url: "/api/searches",
    payload: { name: "Nichts", criteria: { ...EMPTY_CRITERIA, text: "Zzz" } },
  });

  const list = (await app.inject({ url: "/api/searches" })).json<{ name: string; activeCount: number }[]>();

  assert.ok((list.find((s) => s.name === "R34")?.activeCount ?? 0) > 0);
  assert.equal(list.find((s) => s.name === "Nichts")?.activeCount, 0);
});

test("each result of a saved search carries the two times the change marks need", async (t) => {
  const app = await collected(t);
  const id = (await app.inject({ url: "/api/searches" })).json<{ id: string }[]>()[0]?.id;

  for (const url of ["/api/vehicles", `/api/searches/${String(id)}/vehicles`]) {
    const [car] = (await app.inject({ url })).json<{ firstSeenAt: string; priceChangedAt: string | null }[]>();
    assert.ok(car && !Number.isNaN(Date.parse(car.firstSeenAt)), url);
    assert.equal(car.priceChangedAt, null, url);
  }

  const [shared] = (await app.inject({ url: `/api/public/v1/searches/${String(id)}/vehicles` }))
    .json<Record<string, unknown>[]>();
  assert.ok(shared);
  assert.equal("firstSeenAt" in shared || "priceChangedAt" in shared, false, "the public shape is unchanged");
});
