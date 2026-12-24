import { test } from "node:test";
import assert from "node:assert/strict";
import { lastChangeAt } from "../../apps/web/src/lib/priceChange.ts";

const at = (day: string, baseAmount: number) => ({ observedAt: `2026-12-${day}T10:00:00.000Z`, baseAmount });

test("the change is dated by the first sight of the present price", () => {
  const history = [at("01", 41_999), at("05", 41_999), at("07", 38_000), at("20", 38_000)];
  assert.equal(lastChangeAt(history, 38_000), "2026-12-07T10:00:00.000Z");
});

test("the order of the rows does not matter", () => {
  assert.equal(lastChangeAt([at("07", 38_000), at("01", 41_999)], 38_000), "2026-12-07T10:00:00.000Z");
});

test("a price that never moved has no change date", () => {
  assert.equal(lastChangeAt([at("01", 38_000), at("09", 38_000)], 38_000), null);
  assert.equal(lastChangeAt([], 38_000), null);
});

test("a price that is not in the history yet has no change date", () => {
  assert.equal(lastChangeAt([at("01", 41_999)], 38_000), null);
});
