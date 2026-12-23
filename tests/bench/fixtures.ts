import { join } from "node:path";
import { DERIVED_FILE, readDerived, type DerivedPage } from "../../apps/api/src/bench/derived.ts";
import { FIRST_ROUND, readTruth, truthUpTo, type Truth } from "../../apps/api/src/bench/metrics.ts";
import { BENCH_SEARCHES, type BenchSearch } from "../../apps/api/src/bench/searches.ts";

export interface Recorded {
  readonly search: BenchSearch;
  readonly at: Date;
  readonly pages: readonly DerivedPage[];
  readonly truth: Truth;
}

/** The parsed pages and the answer key of one benchmark search, as committed. */
export function recorded(id: string): Recorded {
  const search = BENCH_SEARCHES.find((s) => s.id === id);
  const dir = join("tests", "fixtures", "bench", id);
  const corpus = readDerived(join(dir, DERIVED_FILE));
  const truth = readTruth(join(dir, "truth.json"));
  if (search === undefined || corpus === null || truth === null) throw new Error(`no recorded search ${id}`);
  return { search, at: new Date(corpus.at), pages: corpus.pages, truth: truthUpTo(truth, FIRST_ROUND) };
}

/** Which adverts share a vehicle, written so two stores can be compared. */
export function partition(adverts: readonly { readonly key: string; readonly vehicleId: string }[]): string[] {
  const groups = new Map<string, string[]>();
  for (const a of adverts) groups.set(a.vehicleId, [...(groups.get(a.vehicleId) ?? []), a.key]);
  return [...groups.values()].map((keys) => keys.sort().join(" + ")).sort();
}