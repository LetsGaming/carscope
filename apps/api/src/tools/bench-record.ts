import { join } from "node:path";
import { browserFailure, PlaywrightBrowser } from "@carscope/collector";
import { build } from "../app.ts";
import { loadConfig, type Config } from "../config.ts";
import { COLLECTOR_SHAPE, NO_ANSWER, Recorder } from "../bench/corpus.ts";
import { BENCH_SEARCHES, type BenchSearch } from "../bench/searches.ts";

/**
 * Saves the portal pages behind one benchmark search, so the benchmark can
 * replay them without a network.
 *
 *   npm run bench:record -- <round> <search>
 *     one collection run at the normal limits, every page it was served
 *   npm run bench:record -- <round> <search> --shape <name> <source> <url>...
 *     extra result pages for the answer key, fetched as the capture tool does
 */
const [, , round, searchId, ...rest] = process.argv;
const found = BENCH_SEARCHES.find((s) => s.id === searchId);
if (round === undefined || found === undefined) {
  process.stderr.write(
    "usage: npm run bench:record -- <round> <search> [--shape <name> <source> <url>...]\n"
    + `searches: ${BENCH_SEARCHES.map((s) => s.id).join(", ")}\n`,
  );
  process.exit(1);
}

const search: BenchSearch = found;
const base = loadConfig();
const recorder = new Recorder(join(base.dataDir, "bench", round, search.id), search.id, round);

async function recordCollector(): Promise<void> {
  recorder.reset(COLLECTOR_SHAPE);
  const config: Config = {
    ...base,
    databaseFile: ":memory:",
    logLevel: "warn",
    collect: { ...base.collect, storePhotos: false, maxDetails: 0 },
  };
  const app = await build({ config, withScheduler: false, wrapTransport: recorder.wrap });
  try {
    app.startCollection({ id: `bench-${search.id}`, name: search.name, criteria: search.criteria }, true);
    await app.collectionIdle();
    for (const run of app.currentJob()?.runs ?? []) {
      process.stdout.write(
        `${run.sourceId}: ${run.status}, complete ${String(run.complete)}, fetched ${String(run.fetched)}, `
        + `kept ${String(run.kept)}, dropped ${String(run.dropped)}${run.note === null ? "" : ` (${run.note})`}\n`,
      );
    }
  } finally {
    await app.close();
  }
}

async function recordExtra(shape: string, sourceId: string, urls: readonly string[]): Promise<void> {
  const browser = new PlaywrightBrowser();
  const cfg = base.collect;
  try {
    for (const [index, url] of urls.entries()) {
      if (index > 0) await new Promise((r) => setTimeout(r, cfg.minHostIntervalMs));
      try {
        const page = await browser.fetch(url, {
          headless: cfg.browserHeadless,
          ...(cfg.browserUserAgent === null ? {} : { userAgent: cfg.browserUserAgent }),
          locale: cfg.locale,
          timeoutMs: Math.max(cfg.timeoutMs, 30_000),
          settleMs: cfg.browserSettleMs,
          timezone: cfg.timezone,
          stateDir: join(base.dataDir, "browser-state"),
          ...(cfg.browserCdp === null ? {} : { cdpEndpoint: cfg.browserCdp }),
          ...(cfg.browserProfileDir === null ? {} : { profileDir: cfg.browserProfileDir }),
          ...(cfg.browserChannel === null ? {} : { channel: cfg.browserChannel }),
        });
        recorder.save(shape, sourceId, url, page.status, page.body);
        process.stdout.write(`${String(page.status)} ${String(Math.round(page.body.length / 1024))} KB ${url}\n`);
      } catch (e) {
        const failure = browserFailure(e);
        recorder.save(shape, sourceId, url, NO_ANSWER, null);
        process.stdout.write(`${failure.kind}: ${failure.message} ${url}\n`);
      }
    }
  } finally {
    await browser.close();
  }
}

const shapeAt = rest.indexOf("--shape");
const shape = rest[shapeAt + 1];
const source = rest[shapeAt + 2];
if (shapeAt === -1) await recordCollector();
else if (shape === undefined || source === undefined) process.exitCode = 1;
else await recordExtra(shape, source, rest.slice(shapeAt + 3));
