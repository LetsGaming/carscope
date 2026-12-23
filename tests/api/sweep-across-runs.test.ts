import { test } from "node:test";
import assert from "node:assert/strict";
import { CURRENCY, MARKET, emptyCriteria, ok, type RawListing, type SourceAdapter } from "@carscope/core";
import { HostThrottle, HttpClient, autoScout24, collect } from "@carscope/collector";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { allRows, type SqlRow } from "../../apps/api/src/db/index.ts";
import { SqliteCollectorStore } from "../../apps/api/src/services/store.ts";

const config = loadConfig({
  DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock", COLLECT_STORE_PHOTOS: "false",
});
const PER_PAGE = 2;
const MAX_PAGES = 15;

const car = (n: number): RawListing => ({
  sourceListingId: `gti-${String(n).padStart(3, "0")}`, url: `https://x.invalid/${String(n)}`,
  title: `VW Golf GTI ${String(n)}`, price: 10_000 + n * 137, currency: CURRENCY.eur, photoUrls: [],
  attributes: { make: "Volkswagen", model: "Golf", mileageKm: 20_000 + n * 3_100, firstRegistration: "2015-03", market: MARKET.de },
});

interface LiveRow extends SqlRow { source_listing_id: string }

test("a search with more pages than one run reads is read over several runs, and only then are sold cars ended", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const search = app.searches.create("GTI", { ...emptyCriteria(), text: "VW Golf GTI" });
  let onSale = Array.from({ length: 80 }, (_, i) => car(i + 1));
  const asked: number[] = [];

  const adapter: SourceAdapter = {
    ...autoScout24,
    markets: [MARKET.de],
    unsupported: [],
    needsBrowser: false,
    buildQuery: (_criteria, page) => ({ url: `https://x.invalid/list?page=${String(page)}` }),
    parseList: (body) => {
      const page = Number(body);
      const listings = onSale.slice((page - 1) * PER_PAGE, page * PER_PAGE);
      return ok({ listings, hasMore: page * PER_PAGE < onSale.length, total: onSale.length });
    },
  };
  const http = new HttpClient(new HostThrottle(0), {
    timeoutMs: 1_000, userAgent: "test",
    transport: async (url) => {
      const page = new URL(url).searchParams.get("page") ?? "1";
      asked.push(Number(page));
      return new Response(page);
    },
  });
  let day = 0;
  const run = async () => {
    let tick = Date.parse("2026-12-01T10:00:00Z") + day * 86_400_000;
    day += 1;
    asked.length = 0;
    const now = (): Date => new Date(tick++);
    const result = await collect({
      http, now, cache: app.lookups, store: new SqliteCollectorStore(app.vehicles, app.runs, now),
      options: {
        maxPages: MAX_PAGES, sourceDeadlineMs: 600_000, maxDetails: 0, detailReserveMs: 1_000,
        enrichDetails: false, solverSources: [], rateToBase: () => 1,
      },
    }, adapter, search);
    return { result, pages: [asked[0], asked[asked.length - 1]] };
  };
  const live = (): number => allRows<LiveRow>(app.db.prepare(
    "SELECT source_listing_id FROM listings WHERE delisted_at IS NULL",
  )).length;
  const sweep = async () => [await run(), await run(), await run()];

  const [one, two, three] = await sweep();
  assert.deepEqual([one?.pages, two?.pages, three?.pages], [[1, 15], [15, 29], [29, 40]], "each run takes up where the last one stopped");
  assert.ok(asked.length <= MAX_PAGES, "no run reads more pages than it may");
  assert.equal(one?.result.complete, true, "a run that did its share is not a failed run");
  assert.equal(one?.result.note, "DE: Seiten 1 bis 15 gelesen, das Portal nennt 80 Treffer, der nächste Lauf liest weiter");
  assert.equal(one?.result.delisted, 0, "nothing ends before the portal's last page was reached");
  assert.equal(live(), 80, "every advert of the portal is stored after the sweep");

  // One car is sold. The next sweep does not see it; it ends once a second sweep misses it too,
  // because an advert can slip between pages while a sweep over several runs is under way.
  onSale = onSale.filter((l) => l.sourceListingId !== "gti-007");
  await sweep();
  assert.equal(live(), 80, "one sweep that missed an advert is not yet proof");
  const third = await sweep();
  assert.equal(live(), 79);
  assert.equal(third[2]?.result.delisted, 1);
});

test("a search that fits into one run ends a sold car at once, as before", async (t) => {
  const app = await build({ config, withScheduler: false });
  t.after(() => app.close());
  const search = app.searches.create("GTI", { ...emptyCriteria(), text: "VW Golf GTI" });
  let onSale = [car(1), car(2), car(3)];
  const adapter: SourceAdapter = {
    ...autoScout24, markets: [MARKET.de], unsupported: [], needsBrowser: false,
    buildQuery: () => ({ url: "https://x.invalid/list" }),
    parseList: () => ok({ listings: onSale, hasMore: false }),
  };
  const http = new HttpClient(new HostThrottle(0), { timeoutMs: 1_000, userAgent: "test", transport: async () => new Response("1") });
  const run = async (day: number) => {
    let tick = Date.parse("2026-12-01T10:00:00Z") + day * 86_400_000;
    const now = (): Date => new Date(tick++);
    return collect({
      http, now, cache: app.lookups, store: new SqliteCollectorStore(app.vehicles, app.runs, now),
      options: {
        maxPages: MAX_PAGES, sourceDeadlineMs: 600_000, maxDetails: 0, detailReserveMs: 1_000,
        enrichDetails: false, solverSources: [], rateToBase: () => 1,
      },
    }, adapter, search);
  };
  await run(0);
  onSale = onSale.slice(0, 2);
  assert.equal((await run(1)).delisted, 1);
});
