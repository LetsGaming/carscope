import { test } from "node:test";
import assert from "node:assert/strict";
import { DAY_MS, HOUR_MS, priceFactor, factorComparable } from "@carscope/core";
import { staleNotice } from "../../apps/web/src/lib/sourceState.ts";
import { relativeTime } from "../../apps/web/src/lib/format.ts";
import { factorGap } from "../../apps/web/src/lib/chartData.ts";

// Local noon, so that calendar days do not depend on the time zone.
const NOW = new Date(2026, 11, 9, 12).getTime();
const at = (ms: number): string => new Date(NOW - ms).toISOString();
const source = (label: string, over: { ok: string | null; failures?: number; enabled?: boolean; finished?: string | null }) => ({
  label, enabled: over.enabled ?? true, finishedAt: over.finished === undefined ? at(HOUR_MS) : over.finished,
  lastOkAt: over.ok, fetched: 3, consecutiveFailures: over.failures ?? 0,
});

test("the market line names the portals whose data is old, and since when", () => {
  assert.equal(
    staleNotice([
      source("mobile.de", { ok: at(HOUR_MS) }),
      source("AutoScout24", { ok: at(DAY_MS + 6 * HOUR_MS), failures: 1 }),
      source("Kleinanzeigen", { ok: at(3 * DAY_MS) }),
    ], NOW),
    "ohne neue Daten von AutoScout24 seit gestern, Kleinanzeigen seit 06.12.",
  );
  assert.equal(staleNotice([source("A", { ok: at(HOUR_MS), failures: 2 })], NOW), "ohne neue Daten von A seit heute");
  assert.equal(staleNotice([source("A", { ok: null, failures: 2 })], NOW), "ohne Daten von A");
});

test("portals that are current, off or never run are not named", () => {
  assert.equal(staleNotice([
    source("A", { ok: at(HOUR_MS) }),
    source("B", { ok: at(9 * DAY_MS), enabled: false }),
    source("C", { ok: null, finished: null }),
  ], NOW), null);
});

test("one day is a Tag", () => {
  assert.equal(relativeTime(new Date(Date.now() - DAY_MS).toISOString()), "vor 1 Tag");
  assert.equal(relativeTime(new Date(Date.now() - 2 * DAY_MS).toISOString()), "vor 2 Tagen");
});

test("a missing factor says whether the groups or the difference are too small", () => {
  const cars = Array.from({ length: 40 }, (_, i) => ({ price: 30_000 + (i % 20) * 1_000, dealer: i < 20 }));
  const price = (c: { price: number }): number => c.price;
  assert.equal(priceFactor("dealer", cars, price, (c) => c.dealer), null);
  assert.equal(factorComparable(cars, (c) => c.dealer), true);
  assert.equal(factorComparable(cars.slice(0, 29), (c) => c.dealer), false);
  assert.match(factorGap(0), /zu wenige Fahrzeuge/);
  assert.match(factorGap(1), /ist der Unterschied zu klein/);
  assert.doesNotMatch(factorGap(1), /zu wenige/);
});
