import { test } from "node:test";
import assert from "node:assert/strict";
import { coreYears, inferPeriod, MIN_PERIOD_EVIDENCE, settledYears, type PeriodEvidence } from "@carscope/core";

const evidence = (over: Partial<PeriodEvidence>): PeriodEvidence => ({
  token: "r34",
  withToken: 12, withTokenFrom: 1998, withTokenTo: 2002,
  total: 45, totalFrom: 1989, totalTo: 2009,
  ...over,
});

test("a word covering a narrow slice of the years is read as a period", () => {
  // Five of twenty-one collected Skyline years. A car built then counts even
  // when the advert never says R34, which is how a genuine one headlined
  // "GT-R V-Spec" was missing from every search for it.
  const period = inferPeriod(evidence({}));
  assert.deepEqual(period, { token: "r34", fromYear: 1998, toYear: 2003 });
});

test("a word spread across the generations stays a word", () => {
  // GTR sat in twelve of twenty-one years, because Skylines of every generation
  // have one. Reading it as a period pulled in every Skyline of that era.
  assert.equal(inferPeriod(evidence({ token: "gtr", withTokenFrom: 1991, withTokenTo: 2002 })), null);
});

test("a handful of adverts is not evidence", () => {
  assert.equal(inferPeriod(evidence({ withToken: MIN_PERIOD_EVIDENCE - 1 })), null);
});

test("a word every result carries tells the search nothing", () => {
  assert.equal(inferPeriod(evidence({ withToken: 45, total: 45 })), null);
});

test("a single model year cannot localise anything", () => {
  assert.equal(inferPeriod(evidence({ totalFrom: 1999, totalTo: 1999, withTokenFrom: 1999, withTokenTo: 1999 })), null);
});

test("cars with no registration year are never judged by it", () => {
  assert.equal(inferPeriod(evidence({ withTokenFrom: null, withTokenTo: null })), null);
});

test("the window is padded at its end, because registration trails production", () => {
  const period = inferPeriod(evidence({ withTokenFrom: 1998, withTokenTo: 2002 }));
  assert.ok(period !== null);
  assert.ok(period.toYear > 2002, "an import registered late still counts");
  assert.equal(period.fromYear, 1998, "the year before belongs to the generation before");
});

test("one advert with a stray year does not stretch the years a word stands for", () => {
  const years = [
    { year: 2000, cars: 12 }, { year: 2001, cars: 30 }, { year: 2002, cars: 25 }, { year: 2003, cars: 18 },
    { year: 2004, cars: 9 }, { year: 2024, cars: 1 }, { year: 1991, cars: 1 },
  ];
  assert.deepEqual(coreYears(years), { from: 2000, to: 2004 });
});

test("a handful of adverts keeps every year it has", () => {
  assert.deepEqual(coreYears([{ year: 1998, cars: 2 }, { year: 2001, cars: 2 }]), { from: 1998, to: 2001 });
  assert.equal(coreYears([]), null);
});

test("a year that mostly holds the next generation is not part of the period", () => {
  // Porsche 911 as collected: the 993 sits in 1994 to 1998, and 1998 is mostly the 996.
  const saying = [{ year: 1994, cars: 2 }, { year: 1995, cars: 3 }, { year: 1996, cars: 3 }, { year: 1997, cars: 3 }, { year: 1998, cars: 1 }];
  const all = [{ year: 1994, cars: 4 }, { year: 1995, cars: 4 }, { year: 1996, cars: 7 }, { year: 1997, cars: 3 }, { year: 1998, cars: 15 }, { year: 1999, cars: 24 }];
  assert.deepEqual(settledYears({ from: 1994, to: 1998 }, saying, all), { from: 1994, to: 1997, open: false });
  assert.deepEqual(
    inferPeriod({ token: "993", withToken: 12, withTokenFrom: 1994, withTokenTo: 1997, total: 120, totalFrom: 1970, totalTo: 2026, endContested: true }),
    { token: "993", fromYear: 1994, toYear: 1997 },
  );
});

test("the year after the band is kept out when it belongs to the next generation, and kept when nothing says so", () => {
  const saying = [{ year: 1999, cars: 6 }, { year: 2000, cars: 5 }];
  const quiet = [{ year: 1999, cars: 7 }, { year: 2000, cars: 6 }, { year: 2001, cars: 2 }];
  assert.deepEqual(settledYears({ from: 1999, to: 2000 }, saying, quiet), { from: 1999, to: 2000, open: true });
  const taken = [{ year: 1999, cars: 7 }, { year: 2000, cars: 6 }, { year: 2001, cars: 9 }];
  assert.deepEqual(settledYears({ from: 1999, to: 2000 }, saying, taken), { from: 1999, to: 2000, open: false });
});

test("a few cars that do not say the word leave a year in the period", () => {
  const saying = [{ year: 1999, cars: 6 }, { year: 2000, cars: 5 }];
  const all = [{ year: 1999, cars: 7 }, { year: 2000, cars: 8 }];
  assert.deepEqual(settledYears({ from: 1999, to: 2000 }, saying, all), { from: 1999, to: 2000, open: true });
});
