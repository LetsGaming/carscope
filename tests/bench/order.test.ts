import { test } from "node:test";
import assert from "node:assert/strict";
import { COLLECTOR_SHAPE } from "../../apps/api/src/bench/corpus.ts";
import { derivedRound, replay } from "../../apps/api/src/bench/replay.ts";
import { random } from "../helpers/random.ts";
import { partition, recorded } from "./fixtures.ts";

const SOURCES = ["kleinanzeigen", "autoscout24", "autouncle"];
const DAY_MS = 86_400_000;

/**
 * Which adverts are one car is worked out from what each advert states, so it
 * may not matter which portal answered first or where on a page an advert stood.
 * Before the adverts kept their own facts, 5 of 26 such shuffles grouped the
 * adverts of these searches differently.
 */
for (const [id, seeds] of [["skyline-r34", 4], ["s2000", 4], ["mx5", 6], ["e46-330i", 6]] as const) {
  test(`${id}: the same adverts make the same cars in whatever order they arrive`, async () => {
    const rec = recorded(id);
    const expected = partition((await replay(rec.search.name, rec.search.criteria, [derivedRound(rec.at, rec.pages)])).adverts);
    for (let seed = 1; seed <= seeds; seed += 1) {
      const r = random(seed);
      const shuffled = rec.pages.map((p) => (p.shape !== COLLECTOR_SHAPE || p.page === null
        ? p : { ...p, page: { ...p.page, listings: r.shuffle(p.page.listings) } }));
      const order = r.shuffle(SOURCES);
      const got = partition((await replay(rec.search.name, rec.search.criteria, [derivedRound(rec.at, shuffled)], { order })).adverts);
      assert.deepEqual(got.filter((g) => !expected.includes(g)), [], `seed ${String(seed)}, sources in the order ${order.join(", ")}`);
    }
  });
}

test("reading the same pages again changes neither the cars nor the number of price rows", async () => {
  const rec = recorded("e46-330i");
  const rounds = [0, 1, 2].map((day) => derivedRound(new Date(rec.at.getTime() + day * DAY_MS), rec.pages));
  const twice = await replay(rec.search.name, rec.search.criteria, rounds.slice(0, 2));
  const thrice = await replay(rec.search.name, rec.search.criteria, rounds);
  assert.deepEqual(partition(thrice.adverts), partition(twice.adverts));
  assert.equal(thrice.vehicles, twice.vehicles);
  assert.equal(thrice.snapshots, twice.snapshots, "a third reading of the same prices adds no row");
});
