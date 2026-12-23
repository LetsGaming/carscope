import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MARKET, describe, histogram, isAttributeMatch, isCertainMatch, isDescribedMatch, isDuplicate,
  isSamePlaceMatch, isSameVehicle, isSparseMatch, matchRank, matchScore, percentile,
  type MatchInput,
} from "@carscope/core";
import { CASES, random, type Random } from "../helpers/random.ts";

/**
 * Drawn from small pools on purpose: two random adverts would never be close
 * enough for a rule to fire, and the interesting cases are the near misses.
 */
function advert(r: Random): MatchInput {
  const title = [
    r.pick(["Nissan", "NISSAN", "BMW"]), r.pick(["Skyline", "R34", "330i"]),
    r.pick(["GTT", "GT-R", "Nismo", "280 PS", "Touring"]), r.pick(["RB25DET", "JDM", "TÜV neu", "", "| Seltenes Fahrzeug"]),
  ].join(" ").trim();
  const gearbox = r.pick([undefined, null, "manual", "automatic"]);
  const titles = r.pick([undefined, [title], [title, "R34 GTT JDM Import"]]);
  return {
    make: r.pick(["Nissan", "nissan", "BMW"]),
    model: r.pick(["Skyline", "R34", "330i"]),
    firstRegistration: r.pick([null, "1999", "1999-06", "1999-07", "2000-01", "2026-06"]),
    mileageKm: r.pick([null, 5, 10, 89_745, 89_750, 90_000, 120_000]),
    market: r.pick([MARKET.de, MARKET.at]),
    sellerName: r.pick([null, "Autohaus Nord", "autohaus nord", "Müller"]),
    priceBase: r.pick([0, 1, 44_444, 44_900, 45_000, 45_300]),
    imageHash: r.pick([null, "h1", "h2"]),
    powerW: r.pick([null, 205_000, 206_000, 147_000]),
    title,
    city: r.pick([null, "Rodenbach", "rodenbach", "Potsdam"]),
    postalCode: r.pick([null, "63517", "14480"]),
    sellerType: r.pick([null, "dealer", "private"]),
    ...(gearbox === undefined ? {} : { gearbox }),
    ...(titles === undefined ? {} : { titles }),
  };
}

const RULES = {
  isCertainMatch, isAttributeMatch, isSamePlaceMatch, isSparseMatch, isDescribedMatch, isDuplicate, isSameVehicle,
} as const;

test("whether two adverts are one car does not depend on which one is named first", () => {
  const r = random(1);
  for (let i = 0; i < CASES; i += 1) {
    const a = advert(r);
    const b = advert(r);
    for (const [name, rule] of Object.entries(RULES)) {
      assert.equal(rule(a, b), rule(b, a), `${name} disagrees with itself for ${JSON.stringify({ a, b })}`);
    }
    assert.equal(matchScore(a, b), matchScore(b, a), `matchScore differs for ${JSON.stringify({ a, b })}`);
    assert.equal(matchRank(a, b), matchRank(b, a), `matchRank differs for ${JSON.stringify({ a, b })}`);
  }
});

test("a rank is given exactly when the adverts are one car", () => {
  const r = random(2);
  for (let i = 0; i < CASES; i += 1) {
    const a = advert(r);
    const b = advert(r);
    assert.equal(matchRank(a, b) !== null, isSameVehicle(a, b), JSON.stringify({ a, b }));
  }
});

test("the score stays between nothing and certainty", () => {
  const r = random(3);
  for (let i = 0; i < CASES; i += 1) {
    const score = matchScore(advert(r), advert(r));
    assert.ok(score >= 0 && score <= 1 + 1e-9, `score ${String(score)}`);
  }
});

test("percentiles rise with the share asked for and stay inside the values", () => {
  const r = random(4);
  for (let i = 0; i < CASES; i += 1) {
    const values = Array.from({ length: r.int(1, 40) }, () => r.int(0, 100_000));
    const d = describe(values);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const steps = [low, d.p10, d.p25, d.p50, d.p75, d.p90, high];
    for (let s = 1; s < steps.length; s += 1) {
      assert.ok((steps[s - 1] ?? 0) <= (steps[s] ?? 0), `${JSON.stringify(steps)} for ${JSON.stringify(values)}`);
    }
    assert.equal(d.n, values.length);
    assert.ok(d.mean >= low && d.mean <= high);
  }
});

test("the order of the prices does not change what is said about them", () => {
  const r = random(5);
  for (let i = 0; i < CASES / 10; i += 1) {
    const values = Array.from({ length: r.int(1, 40) }, () => r.int(100, 100_000));
    assert.deepEqual(describe(r.shuffle(values)), describe(values));
    const sorted = [...values].sort((a, b) => a - b);
    assert.equal(percentile(sorted, 0), sorted[0]);
    assert.equal(percentile(sorted, 1), sorted[sorted.length - 1]);
  }
});

test("every price lands in exactly one band", () => {
  const r = random(6);
  for (let i = 0; i < CASES / 10; i += 1) {
    const values = Array.from({ length: r.int(1, 60) }, () => r.int(100, 300_000));
    const bands = histogram(values, 4_000);
    const counted = bands.reduce((sum, band) => sum + band.count, 0);
    assert.equal(counted, values.length, `${String(counted)} of ${String(values.length)} counted for ${JSON.stringify(values)}`);
  }
});
