import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { correctlyListed, readBaseline, score, shares } from "../../apps/api/src/bench/metrics.ts";
import { derivedRound, replay } from "../../apps/api/src/bench/replay.ts";
import { BENCH_SEARCHES } from "../../apps/api/src/bench/searches.ts";
import { universeOf } from "../../apps/api/src/bench/universe.ts";
import { partition, recorded } from "./fixtures.ts";

const ROUNDING = 1e-9;
const pct = (value: number): string => `${(value * 100).toFixed(1)} %`;

/**
 * The recorded pages of each open search, replayed through the collector, the
 * store, the result query and the report. Two files hold what the result is
 * compared with. `baseline.json` is where the search stood before any fix: no
 * advert it listed correctly may ever be lost. `accepted.json` is the best state
 * reached since: no figure may fall behind it. It is rewritten with
 * `npm run bench -- --accept`, so every step back is a visible change to that file.
 *
 * The held-out searches are left out on purpose: nothing may be tuned to them.
 */
for (const search of BENCH_SEARCHES.filter((s) => !s.heldOut)) {
  test(`${search.id}: no advert the search listed correctly is lost, and no figure fell behind`, async () => {
    const rec = recorded(search.id);
    const dir = join("tests", "fixtures", "bench", search.id);
    const baseline = readBaseline(join(dir, "baseline.json"));
    const accepted = readBaseline(join(dir, "accepted.json")) ?? baseline;
    assert.ok(baseline !== null && accepted !== null, "a baseline is recorded");

    const result = await replay(search.name, search.criteria, [derivedRound(rec.at, rec.pages)]);
    const s = score(rec.truth, universeOf(rec.pages), result);

    const listed = new Set(correctlyListed(rec.truth, s));
    const wanted = (key: string): boolean => rec.truth.get(key)?.matches === "yes";
    const lost = [...new Set([...baseline.correct, ...accepted.correct])].filter((key) => wanted(key) && !listed.has(key));
    assert.deepEqual(lost, [], "adverts that were listed correctly are gone");

    const now = shares(s);
    assert.ok(s.missed.length <= accepted.missed, `missed ${String(s.missed.length)}, was ${String(accepted.missed)}`);
    assert.ok(now.wronglyListedShare <= accepted.wronglyListedShare + ROUNDING, `wrongly listed ${pct(now.wronglyListedShare)}, was ${pct(accepted.wronglyListedShare)}`);
    assert.ok(now.falseMergeShare <= accepted.falseMergeShare + ROUNDING, `wrong merges ${pct(now.falseMergeShare)}, was ${pct(accepted.falseMergeShare)}`);
    assert.ok(now.falseSplitShare <= accepted.falseSplitShare + ROUNDING, `wrong splits ${pct(now.falseSplitShare)}, was ${pct(accepted.falseSplitShare)}`);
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
