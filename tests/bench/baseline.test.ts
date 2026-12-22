import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { correctlyListed, readBaseline, score } from "../../apps/api/src/bench/metrics.ts";
import { derivedRound, replay } from "../../apps/api/src/bench/replay.ts";
import { BENCH_SEARCHES } from "../../apps/api/src/bench/searches.ts";
import { universeOf } from "../../apps/api/src/bench/universe.ts";
import { partition, recorded } from "./fixtures.ts";

/**
 * The recorded pages of each open search, replayed through the collector, the
 * store, the result query and the report. The held-out searches are left out on
 * purpose: nothing may be tuned to them.
 */
for (const search of BENCH_SEARCHES.filter((s) => !s.heldOut)) {
  test(`${search.id}: no advert the search listed correctly is lost, and no figure got worse`, async () => {
    const rec = recorded(search.id);
    const baseline = readBaseline(join("tests", "fixtures", "bench", search.id, "baseline.json"));
    assert.ok(baseline !== null, "a baseline is recorded");

    const result = await replay(search.name, search.criteria, [derivedRound(rec.at, rec.pages)]);
    const s = score(rec.truth, universeOf(rec.pages), result);

    const listed = new Set(correctlyListed(rec.truth, s));
    assert.deepEqual(baseline.correct.filter((key) => !listed.has(key)), [], "adverts listed at the baseline are gone");
    assert.ok(s.missed.length <= baseline.missed, `missed ${String(s.missed.length)}, was ${String(baseline.missed)}`);
    assert.ok(s.wronglyListed.length <= baseline.wronglyListed, `wrongly listed ${String(s.wronglyListed.length)}, was ${String(baseline.wronglyListed)}`);
    assert.ok(s.falseMerges.length <= baseline.falseMerges, `wrong merges ${String(s.falseMerges.length)}, was ${String(baseline.falseMerges)}`);
    assert.ok(s.falseSplits.length <= baseline.falseSplits, `wrong splits ${String(s.falseSplits.length)}, was ${String(baseline.falseSplits)}`);
  });
}

test("replaying the same pages twice stores the same cars", async () => {
  const rec = recorded("skyline-r34");
  const rounds = [derivedRound(rec.at, rec.pages)];
  const first = await replay(rec.search.name, rec.search.criteria, rounds);
  const second = await replay(rec.search.name, rec.search.criteria, rounds);
  assert.deepEqual(partition(second.adverts), partition(first.adverts));
  assert.deepEqual(second.report, first.report);
});
