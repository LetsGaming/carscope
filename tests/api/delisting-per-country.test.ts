import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CURRENCY, MARKET, emptyCriteria, ok, type Market, type RawListing, type SourceAdapter,
} from "@carscope/core";
import { HostThrottle, HttpClient, autoScout24, collect } from "@carscope/collector";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { allRows, type SqlRow } from "../../apps/api/src/db/index.ts";
import { SqliteCollectorStore } from "../../apps/api/src/services/store.ts";

const config = loadConfig({
  DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock", COLLECT_STORE_PHOTOS: "false",
});

const car = (id: string, market: Market, km: number): RawListing => ({
  sourceListingId: id, url: `https://x.invalid/${id}`, title: `Honda S2000 ${id}`, price: 30_000 + km,
  currency: CURRENCY.eur, photoUrls: [],
  attributes: { make: "Honda", model: "S2000", mileageKm: km, firstRegistration: "2003-05", market },
});

/** One portal asked about two countries. What each country answers is set per run. */
function portal(answers: Readonly<Record<string, { status: number; cars: readonly RawListing[] }>>) {
  const adapter: SourceAdapter = {
    ...autoScout24,
    markets: [MARKET.de, MARKET.at],
    unsupported: [],
    needsBrowser: false,
    buildQuery: (_criteria, _page, ctx) => ({ url: `https://x.invalid/${ctx.market}` }),
    parseList: (body) => ok({ listings: answers[body]?.cars ?? [], hasMore: false }),
  };
  const http = new HttpClient(new HostThrottle(0), {
    timeoutMs: 1_000, userAgent: "test",
    transport: async (url) => {
      const market = new URL(url).pathname.slice(1);
      return new Response(market, { status: answers[market]?.status ?? 200 });
    },
  });
  return { adapter, http };
}

interface LiveRow extends SqlRow { source_listing_id: string; delisted_at: string | null }

test("a country that fails, or that the portal does not serve, does not keep the other country's sold cars for sale", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const search = app.searches.create("S2000", { ...emptyCriteria(), text: "Honda S2000" });
  const live = (): string[] => allRows<LiveRow>(app.db.prepare(
    "SELECT source_listing_id, delisted_at FROM listings ORDER BY source_listing_id",
  )).filter((row) => row.delisted_at === null).map((row) => row.source_listing_id);

  const run = async (day: number, answers: Parameters<typeof portal>[0]) => {
    let tick = Date.parse("2026-12-01T10:00:00Z") + day * 86_400_000;
    const now = (): Date => new Date(tick++);
    const { adapter, http } = portal(answers);
    return collect({
      http, now, store: new SqliteCollectorStore(app.vehicles, app.runs, now),
      options: {
        maxPages: 3, sourceDeadlineMs: 30_000, maxDetails: 0, detailReserveMs: 1_000,
        enrichDetails: false, solverSources: [], rateToBase: () => 1,
      },
    }, adapter, search);
  };

  const germany = [car("de-1", MARKET.de, 80_000), car("de-2", MARKET.de, 120_000)];
  const austria = [car("at-1", MARKET.at, 60_000), car("at-2", MARKET.at, 150_000)];
  await run(0, { DE: { status: 200, cars: germany }, AT: { status: 200, cars: austria } });
  assert.deepEqual(live(), ["at-1", "at-2", "de-1", "de-2"]);

  const failed = await run(1, { DE: { status: 200, cars: germany.slice(0, 1) }, AT: { status: 500, cars: [] } });
  assert.deepEqual(live(), ["at-1", "at-2", "de-1"], "the German car that left is ended, the Austrian ones were not looked for");
  assert.equal(failed.complete, false, "the run still counts as cut short, so the portal is asked again soon");

  const unserved = await run(2, { DE: { status: 200, cars: germany.slice(0, 1) }, AT: { status: 404, cars: [] } });
  assert.deepEqual(live(), ["at-1", "at-2", "de-1"], "a country without a page ends nothing");
  assert.equal(unserved.complete, true, "a page the portal does not have is not a read that stopped early");

  await run(3, { DE: { status: 200, cars: germany.slice(0, 1) }, AT: { status: 200, cars: austria.slice(1) } });
  assert.deepEqual(live(), ["at-2", "de-1"]);
});
