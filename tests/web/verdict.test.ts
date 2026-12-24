import { test } from "node:test";
import assert from "node:assert/strict";
import { COMPARISON, type Comparison } from "@carscope/core";
import { comparisonSet, verdict } from "../../apps/web/src/lib/verdict.ts";

const set: Comparison = { basis: COMPARISON.year, n: 13, min: 16_500, p25: 24_490, p50: 36_800, p75: 39_999, max: 45_000 };
const plain = (text: string): string => text.replaceAll(/\s/g, " ");

test("a price in the middle half carries no colour", () => {
  const v = verdict(38_000, set);
  assert.equal(plain(v?.distance ?? ""), "1.200 € über dem Median");
  assert.equal(v?.zone, "in der mittleren Hälfte");
  assert.equal(v?.tone, null);
});

test("only the outer quarters are coloured", () => {
  assert.equal(verdict(20_000, set)?.tone, "under");
  assert.equal(verdict(20_000, set)?.zone, "im günstigsten Viertel");
  assert.equal(verdict(43_900, set)?.tone, "over");
  assert.equal(verdict(43_900, set)?.zone, "im teuersten Viertel");
});

test("a price on a bound of the middle half belongs to it", () => {
  assert.equal(verdict(24_490, set)?.tone, null);
  assert.equal(verdict(39_999, set)?.tone, null);
});

test("a price within one percent of the median is the median", () => {
  assert.equal(verdict(36_800, set)?.distance, "Am Median");
  assert.equal(verdict(37_100, set)?.distance, "Am Median");
  assert.notEqual(verdict(37_200, set)?.distance, "Am Median");
});

test("no verdict without a median", () => {
  assert.equal(verdict(38_000, { ...set, basis: COMPARISON.none }), null);
});

test("the set names its size and what it holds", () => {
  assert.equal(comparisonSet(set, 4), "13 Angeboten der letzten 12 Monate (4 aktiv, 9 beendet), weil weniger als 5 aktiv sind");
  assert.equal(comparisonSet({ ...set, basis: COMPARISON.active, n: 12 }, 12), "12 aktiven Angeboten dieser Suche");
});

test("an ended advert states its last distance", () => {
  assert.equal(plain(verdict(20_000, set, true)?.distance ?? ""), "Zuletzt 16.800 € unter dem Median");
  assert.equal(verdict(36_800, set, true)?.distance, "Zuletzt am Median");
});
