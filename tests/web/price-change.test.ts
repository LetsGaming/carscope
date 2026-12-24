import { test } from "node:test";
import assert from "node:assert/strict";
import { lastChangeAt } from "../../apps/web/src/lib/priceChange.ts";

const at = (day: string, baseAmount: number, sourceId = "a") => ({ observedAt: `2026-12-${day}T10:00:00.000Z`, baseAmount, sourceId });

test("the change is dated by the first sight of the new price", () => {
  assert.equal(lastChangeAt([at("01", 41_999), at("05", 41_999), at("07", 38_000), at("20", 38_000)]), "2026-12-07T10:00:00.000Z");
});

test("the order of the rows does not matter", () => {
  assert.equal(lastChangeAt([at("07", 38_000), at("01", 41_999)]), "2026-12-07T10:00:00.000Z");
});

test("a second portal that follows later is not a second change", () => {
  const history = [at("01", 37_500, "a"), at("01", 37_500, "b"), at("06", 36_800, "a"), at("07", 36_800, "b")];
  assert.equal(lastChangeAt(history), "2026-12-06T10:00:00.000Z");
});

test("of two changes the later one is named", () => {
  assert.equal(lastChangeAt([at("01", 27_000), at("05", 25_000), at("09", 24_490)]), "2026-12-09T10:00:00.000Z");
});

test("a price that never moved has no change date", () => {
  assert.equal(lastChangeAt([at("01", 38_000), at("09", 38_000)]), null);
  assert.equal(lastChangeAt([]), null);
});
