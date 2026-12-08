import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_CRITERIA } from "@carscope/core";
import { sourceState, summarise } from "../../apps/web/src/lib/sourceState.ts";
import { criteriaSummary } from "../../apps/web/src/lib/criteriaSummary.ts";
import { position, priceScale } from "../../apps/web/src/lib/priceScale.ts";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const source = {
  enabled: true, finishedAt: "2026-12-08T11:00:00Z", lastOkAt: "2026-12-08T11:00:00Z",
  fetched: 4, consecutiveFailures: 0,
};

test("old data never counts as current", () => {
  assert.equal(sourceState(source, NOW), "fresh");
  assert.equal(sourceState({ ...source, finishedAt: "2026-12-05T11:00:00Z", lastOkAt: "2026-12-05T11:00:00Z" }, NOW), "stale");
  assert.equal(sourceState({ ...source, consecutiveFailures: 1 }, NOW), "failed");
  assert.equal(sourceState({ ...source, finishedAt: null, lastOkAt: null }, NOW), "never");
  assert.equal(sourceState({ ...source, fetched: 0 }, NOW), "empty");
  assert.equal(sourceState({ ...source, enabled: false }, NOW), "off");
});

test("the header names each state that occurs", () => {
  assert.equal(summarise([source, { ...source, consecutiveFailures: 2 }], NOW), "1 aktuell, 1 gestört");
  assert.equal(summarise([{ ...source, enabled: false }], NOW), "keine Quelle aktiv");
});

test("the closed form says what is being filtered", () => {
  assert.equal(
    criteriaSummary({ ...EMPTY_CRITERIA, markets: ["DE", "NL"], priceEur: { min: 25000, max: null }, registrationYear: { min: 1998, max: 2002 } }),
    "DE NL, ab 25.000 €, EZ 1998–2002",
  );
});

test("one far outlier does not squeeze the other prices together", () => {
  const scale = priceScale({ basis: "active", n: 6, min: 31_000, p25: 33_700, p50: 36_750, p75: 43_900, max: 189_000 });
  assert.ok(scale);
  assert.ok(scale.to < 70_000);
  assert.equal(position(scale, 189_000).outside, "above");
  assert.equal(position(scale, 36_750).outside, null);
  assert.equal(priceScale({ basis: "none", n: 1, min: 1, p25: 1, p50: 1, p75: 1, max: 1 }), null);
});

test("a price under the scale is marked, and equal prices still give a scale", () => {
  const scale = priceScale({ basis: "active", n: 5, min: 30_000, p25: 30_000, p50: 30_000, p75: 30_000, max: 30_000 });
  assert.ok(scale);
  assert.ok(scale.to > scale.from);
  assert.equal(position(scale, 30_000).percent, 50);
  assert.deepEqual(position(scale, 100), { percent: 0, outside: "below" });
});
