import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_CRITERIA } from "@carscope/core";
import { sourceState, summarise } from "../../apps/web/src/lib/sourceState.ts";
import { criteriaSummary } from "../../apps/web/src/lib/criteriaSummary.ts";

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
