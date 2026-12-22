import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config.ts";
import { readManifest } from "../bench/corpus.ts";
import { DERIVED_FILE, readDerived, writeDerived, type DerivedCorpus } from "../bench/derived.ts";
import { baselineOf, rates, readTruth, score, type Score } from "../bench/metrics.ts";
import { derivedRound, rawRound, replay } from "../bench/replay.ts";
import { scenarios } from "../bench/scenarios.ts";
import { BENCH_SEARCHES } from "../bench/searches.ts";
import { derive, universeOf } from "../bench/universe.ts";

/**
 * Replays the recorded portal pages through the real pipeline and compares the
 * result with the answer key.
 *
 *   npm run bench                         every open search
 *   npm run bench -- --search golf-gti    one search
 *   npm run bench -- --derive             also write the parsed pages into tests/fixtures/bench
 *   npm run bench -- --dump               also write what was stored, for labelling
 *   npm run bench -- --pages-only         write the parsed pages and stop before any replay
 *   npm run bench -- --scenarios          also replay the constructed later runs
 *   npm run bench -- --baseline           write the result as the starting point (done once, before any fix)
 *   npm run bench -- --accept             write the result as the state no later change may fall behind
 *   npm run bench -- --final              include the held-out searches
 *
 * With the raw pages under DATA_DIR/bench the parsers run too. Without them the
 * parsed pages in tests/fixtures/bench are replayed.
 */
const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? null : args[at + 1] ?? null;
};
const round = flag("round") ?? "r1";
const only = flag("search");
const final = args.includes("--final");
const dataDir = loadConfig().dataDir;
const FIXTURES = join("tests", "fixtures", "bench");
const pct = (value: number): string => `${(value * 100).toFixed(1)} %`;
const json = (value: unknown): string => `${JSON.stringify(value, null, 1)}\n`;

const DAY_MS = 24 * 60 * 60 * 1000;
const scores: Record<string, Score> = {};
for (const search of BENCH_SEARCHES) {
  if (only !== null && search.id !== only) continue;
  if (search.heldOut && !final) continue;
  const dir = join(dataDir, "bench", round, search.id);
  const fixtures = join(FIXTURES, search.id);
  const manifest = readManifest(dir);
  const stored: DerivedCorpus | null = manifest === null ? readDerived(join(fixtures, DERIVED_FILE)) : null;
  if (manifest === null && stored === null) { process.stdout.write(`${search.id}: not recorded\n`); continue; }

  const pages = manifest === null ? stored?.pages ?? [] : derive(dir, manifest);
  const replayed = manifest === null
    ? derivedRound(new Date(stored?.at ?? 0), pages)
    : rawRound(dir, manifest);
  if (manifest !== null && args.includes("--derive")) {
    mkdirSync(fixtures, { recursive: true });
    writeDerived(join(fixtures, DERIVED_FILE), { at: replayed.at.toISOString(), pages });
  }

  const universe = universeOf(pages);
  if (args.includes("--pages-only")) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "universe.json"), json(universe));
    process.stdout.write(`${search.id}: ${String(universe.length)} adverts on the pages\n`);
    continue;
  }
  const result = await replay(search.name, search.criteria, [replayed]);
  const unread = pages.filter((p) => p.page === null).length;
  process.stdout.write(
    `${search.id} (${manifest === null ? "parsed pages" : "raw pages"}): ${String(universe.length)} adverts on the pages, `
    + `${String(result.adverts.length)} stored, ${String(result.adverts.filter((a) => a.listed).length)} listed, `
    + `${String(result.report.activeCount)} cars, ${String(unread)} of ${String(pages.length)} pages unread, `
    + `${String(result.unrecorded.length)} pages not recorded\n`,
  );
  for (const run of result.runs) {
    process.stdout.write(`  ${run.sourceId}: ${run.status}, complete ${String(run.complete)}, kept ${String(run.kept)} of ${String(run.fetched)}\n`);
  }
  if (args.includes("--dump")) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "universe.json"), json(universe));
    writeFileSync(join(dir, "stored.json"), json(result.adverts));
    writeFileSync(join(dir, "unread.json"), json(pages.filter((p) => p.page === null).map((p) => ({ url: p.url, status: p.status, reason: p.reason }))));
  }

  const truth = readTruth(join(fixtures, "truth.json"));
  if (truth === null) { process.stdout.write("  no answer key yet\n"); continue; }
  const s = score(truth, universe, result);
  const r = rates(s);
  scores[search.id] = s;
  if (args.includes("--baseline")) writeFileSync(join(fixtures, "baseline.json"), json(baselineOf(truth, s)));
  if (args.includes("--accept")) writeFileSync(join(fixtures, "accepted.json"), json(baselineOf(truth, s)));
  process.stdout.write(
    `  missed ${String(s.missed.length)}/${String(s.wanted)} (${pct(r.missed)}), wrongly listed ${String(s.wronglyListed.length)}, `
    + `merged ${String(s.falseMerges.length)}/${String(s.vehicles)} (${pct(r.merged)}), split ${String(s.falseSplits.length)}/${String(s.cars)} (${pct(r.split)}), `
    + `ended wrongly ${String(s.falseDelistings.length)}/${String(s.live)} (${pct(r.delisted)}), `
    + `count ${String(s.count.got)} vs ${String(s.count.truth)}, median ${String(Math.round(s.median.got))} vs ${String(Math.round(s.median.truth))} (${pct(r.statistics)}), `
    + `unlabelled ${String(s.unlabelled.length)}\n`,
  );

  if (!args.includes("--scenarios")) continue;
  // The first run is replayed from the parsed pages here, so that a later run can be a changed copy of it.
  const first = derivedRound(replayed.at, pages);
  for (const scenario of scenarios(pages, truth)) {
    const later = scenario.later.map((changed, i) => derivedRound(new Date(replayed.at.getTime() + (i + 1) * DAY_MS), changed));
    const after = await replay(search.name, search.criteria, [first, ...later]);
    const latest = universeOf([...scenario.later].reverse().flat().concat(pages));
    const sc = score(scenario.truth, latest, after);
    const rc = rates(sc);
    scores[`${search.id}/${scenario.id}`] = sc;
    process.stdout.write(
      `  ${scenario.id}: missed ${String(sc.missed.length)}/${String(sc.wanted)}, merged ${String(sc.falseMerges.length)}, split ${String(sc.falseSplits.length)}, `
      + `ended wrongly ${String(sc.falseDelistings.length)}/${String(sc.live)}, still shown ${String(sc.stillShown.length)}/${String(sc.ended)}, `
      + `count ${String(sc.count.got)} vs ${String(sc.count.truth)}, median ${String(Math.round(sc.median.got))} vs ${String(Math.round(sc.median.truth))} (${pct(rc.statistics)}), `
      + `vehicles ${String(result.vehicles)} to ${String(after.vehicles)}\n`,
    );
  }
}

mkdirSync(join(dataDir, "bench"), { recursive: true });
writeFileSync(join(dataDir, "bench", `report-${round}.json`), json(scores));
