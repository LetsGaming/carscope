import { test } from "node:test";
import assert from "node:assert/strict";
import { comparisonSet, medianStay } from "../../packages/core/src/stats.ts";

const ended = (...days: number[]) => days.map((d) => ({ days: d, ended: true }));
const listed = (...days: number[]) => days.map((d) => ({ days: d, ended: false }));

test("an advert still up keeps the typical stay from reading short", () => {
  // Counting everything as finished gives 30, counting only ended ones gives 20.
  assert.equal(medianStay([...ended(10, 20, 30), ...listed(25, 200, 300)]), 30);
  assert.equal(medianStay([...ended(10, 20), ...listed(30, 200, 300, 400)]), null);
});

test("an exact half counts as reached", () => {
  assert.equal(medianStay(ended(1, 2, 3, 4, 5, 6)), 3);
});

test("the typical stay needs a sample", () => {
  assert.equal(medianStay(ended(1, 2, 3, 4)), null);
});

test("too few cars for sale are compared with the past year, and say so", () => {
  const active = comparisonSet([1, 2, 3, 4, 5], [100, 200, 300, 400, 500]);
  assert.deepEqual([active.basis, active.p50, active.n], ["active", 3, 5]);
  const year = comparisonSet([1, 2], [100, 200, 300, 400, 500]);
  assert.deepEqual([year.basis, year.p50, year.min, year.max], ["year", 300, 100, 500]);
  assert.equal(comparisonSet([1], [1, 2]).basis, "none");
});
