import {
  ALL_ADAPTERS, collect, HostThrottle, HttpClient, type CollectionRun, type Transport,
} from "@carscope/collector";
import { FAILURE, err, failure, ok, type Criteria, type SourceAdapter } from "@carscope/core";
import type { FastifyInstance } from "fastify";
import { build } from "../app.ts";
import { loadConfig } from "../config.ts";
import { allRows, type SqlRow } from "../db/index.ts";
import type { MarketReport } from "../services/market.ts";
import { SqliteCollectorStore } from "../services/store.ts";
import { COLLECTOR_SHAPE, NO_ANSWER, readCapture, type Manifest } from "./corpus.ts";
import type { DerivedPage } from "./derived.ts";

/** What one request was answered with when it was recorded. */
export interface Answer {
  readonly status: number;
  /** The page as served, or null when only its parsed form is kept. */
  readonly body: string | null;
  readonly parsed: DerivedPage | null;
}

/** One recorded collection run, replayed at the time it is said to happen. */
export interface ReplayRound {
  readonly at: Date;
  readonly answers: ReadonlyMap<string, Answer>;
}

/**
 * The first two rounds were recorded while the Kleinanzeigen address still carried the
 * seller's model filter. Their pages answer the address without it, so a replay of those
 * rounds shows at least what that filter let through, and no more.
 */
const asAskedNow = (url: string): string => url.replace(/\+autos\.model_s:[^+/]*/, "");

/** The pages as the portals served them: the parsers run again. */
export function rawRound(dir: string, manifest: Manifest): ReplayRound {
  const answers = new Map<string, Answer>();
  for (const capture of manifest.captures) {
    if (capture.shape !== COLLECTOR_SHAPE) continue;
    answers.set(asAskedNow(capture.url), { status: capture.status, body: readCapture(dir, capture), parsed: null });
  }
  return { at: new Date(manifest.captures[0]?.at ?? 0), answers };
}

/** The pages after their parser ran: everything behind the parsers runs again. */
export function derivedRound(at: Date, pages: readonly DerivedPage[]): ReplayRound {
  const answers = new Map<string, Answer>();
  for (const page of pages) {
    if (page.shape === COLLECTOR_SHAPE) answers.set(asAskedNow(page.url), { status: page.status, body: null, parsed: page });
  }
  return { at, answers };
}

/** Hands back what the parser produced when the page was recorded. */
function withParsedPages(adapter: SourceAdapter, answers: ReadonlyMap<string, Answer>): SourceAdapter {
  return {
    ...adapter,
    parseList(_body, spec) {
      const parsed = answers.get(spec.url)?.parsed;
      if (parsed === undefined || parsed === null) return adapter.parseList(_body, spec);
      return parsed.page === null
        ? err(failure(FAILURE.parse, parsed.reason ?? "page could not be read when recorded"))
        : ok(parsed.page);
    },
  };
}

export interface StoredAdvert {
  readonly key: string;
  readonly vehicleId: string;
  /** The advert itself is not ended. */
  readonly live: boolean;
  /** Its car is in the result list of the search. */
  readonly listed: boolean;
  readonly heldReason: string | null;
}

export interface ReplayResult {
  readonly runs: readonly CollectionRun[];
  /** Pages the collector asked for that the recording does not hold. */
  readonly unrecorded: readonly string[];
  readonly adverts: readonly StoredAdvert[];
  readonly report: MarketReport;
  /** Rows in the store after the last round. */
  readonly vehicles: number;
  readonly snapshots: number;
}

export const advertKey = (sourceId: string, sourceListingId: string): string => `${sourceId}:${sourceListingId}`;

interface AdvertRow extends SqlRow {
  source_id: string;
  source_listing_id: string;
  vehicle_id: string;
  delisted_at: string | null;
  held_reason: string | null;
}

export interface ReplayOptions {
  /** Source ids in the order they are collected; the configured sources in registry order when absent. */
  readonly order?: readonly string[];
}

/**
 * Runs the recorded pages through the real collector, store and consolidation
 * on an empty in-memory database, then hands the app to `read`. The steps after
 * the sources mirror `run` in plugins/collector.ts.
 */
export async function replayInto<T>(
  name: string,
  criteria: Criteria,
  rounds: readonly ReplayRound[],
  read: (app: FastifyInstance, played: { runs: readonly CollectionRun[]; unrecorded: readonly string[] }) => T | Promise<T>,
  options: ReplayOptions = {},
): Promise<T> {
  const config = loadConfig({
    DATABASE_FILE: ":memory:", LOG_LEVEL: "silent",
    COLLECT_ENABLED_SOURCES: "mock", COLLECT_STORE_PHOTOS: "false",
  });
  const enabled = options.order ?? loadConfig({}).collect.enabledSources;
  const adapters = enabled.flatMap((id) => ALL_ADAPTERS.filter((a) => a.id === id));
  const cfg = config.collect;

  const app = await build({ config, withScheduler: false });
  try {
    const search = app.searches.create(name, criteria);
    const runs: CollectionRun[] = [];
    const unrecorded: string[] = [];

    for (const round of rounds) {
      let tick = round.at.getTime();
      const now = (): Date => new Date(tick++);
      const transport: Transport = async (url) => {
        const answer = round.answers.get(url);
        if (answer === undefined) {
          unrecorded.push(url);
          throw new Error("page was not recorded");
        }
        if (answer.status === NO_ANSWER || (answer.body === null && answer.parsed === null)) {
          throw new Error("no answer when recorded");
        }
        return new Response(answer.body ?? "", { status: answer.status });
      };
      const http = new HttpClient(new HostThrottle(0), {
        timeoutMs: cfg.timeoutMs, userAgent: "carscope-bench", transport, browserTransport: transport,
      });
      const store = new SqliteCollectorStore(app.vehicles, app.runs, now);

      for (const adapter of adapters) {
        runs.push(await collect({
          http, store, now, cache: app.lookups,
          options: {
            maxPages: cfg.maxPages,
            sourceDeadlineMs: cfg.sourceDeadlineMs,
            maxDetails: 0,
            detailReserveMs: cfg.timeoutMs,
            enrichDetails: false,
            solverSources: [],
            rateToBase: (currency) => app.fx.rateFor(currency),
          },
        }, withParsedPages(adapter, round.answers), search));
      }
      app.vehicles.reassessAll();
      app.vehicles.consolidate();
    }
    return await read(app, { runs, unrecorded });
  } finally {
    await app.close();
  }
}

/** Which stored advert belongs to which vehicle, and whether the search lists it. */
export function storedAdverts(app: FastifyInstance, criteria: Criteria): StoredAdvert[] {
  const listed = new Set(app.vehicles.search(criteria, true).map((row) => row.id));
  return allRows<AdvertRow>(app.db.prepare(`
    SELECT l.source_id, l.source_listing_id, l.vehicle_id, l.delisted_at, v.held_reason
    FROM listings l JOIN vehicles v ON v.id = l.vehicle_id
    ORDER BY l.source_id, l.source_listing_id
  `)).map((row): StoredAdvert => ({
    key: advertKey(row.source_id, row.source_listing_id),
    vehicleId: row.vehicle_id,
    live: row.delisted_at === null,
    listed: listed.has(row.vehicle_id),
    heldReason: row.held_reason,
  }));
}

export function replay(
  name: string, criteria: Criteria, rounds: readonly ReplayRound[], options: ReplayOptions = {},
): Promise<ReplayResult> {
  return replayInto(name, criteria, rounds, (app, played) => {
    const counts = app.vehicles.counts();
    return {
      ...played,
      adverts: storedAdverts(app, criteria),
      report: app.market.report(criteria),
      vehicles: counts.vehicles, snapshots: counts.snapshots,
    };
  }, options);
}