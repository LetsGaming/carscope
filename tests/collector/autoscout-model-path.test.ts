import { test } from "node:test";
import assert from "node:assert/strict";
import { FAILURE, MARKET, emptyCriteria, err, failure, ok, type HintContext } from "@carscope/core";
import { autoScout24, autoUncle } from "@carscope/collector";
import { modelPaths } from "../../packages/collector/src/adapters/autoscout24.ts";

test("the addresses a model may have are tried narrowest first", () => {
  assert.deepEqual(modelPaths("Golf", "Golf GTI"), ["golf-gti", "golf"]);
  assert.deepEqual(modelPaths("330i", "330i E46"), ["330i-e46", "330i", "330"]);
  assert.deepEqual(modelPaths("S2000", "S2000"), ["s2000"]);
});

/** A portal that has a page for some model addresses and none for the others. */
function portal(existing: readonly string[], failing: readonly string[] = []) {
  const asked: string[] = [];
  const kept = new Map<string, string | null>();
  const ctx: HintContext = {
    async fetchText(url) {
      const path = new URL(url).pathname;
      asked.push(path);
      if (failing.some((p) => path.endsWith(p))) return err(failure(FAILURE.timeout, "timed out"));
      return existing.some((p) => path.endsWith(p)) ? ok("<html>") : err(failure(FAILURE.notFound, "no such page", 404));
    },
    async cached(key, produce) {
      if (kept.has(key)) return kept.get(key) ?? null;
      const value = await produce();
      kept.set(key, value);
      return value;
    },
  };
  return { ctx, asked };
}

const search = (text: string) => ({ ...emptyCriteria(), text });
const urlFor = async (text: string, existing: readonly string[], failing: readonly string[] = []) => {
  const { ctx, asked } = portal(existing, failing);
  const hints = await autoScout24.resolveHints?.(search(text), ctx) ?? {};
  return { url: autoScout24.buildQuery(search(text), 1, { market: MARKET.at, hints }).url, asked, ctx };
};

test("a model that has a page of its own is read from there, in every country", async () => {
  const { url } = await urlFor("VW Golf GTI", ["/volkswagen/golf-gti", "/volkswagen/golf"]);
  assert.ok(url.startsWith("https://www.autoscout24.at/lst/volkswagen/golf-gti?"), url);
});

test("a model the portal names by its number alone is found under that number", async () => {
  const { url, asked } = await urlFor("BMW 330i E46", ["/bmw/330"]);
  assert.ok(url.startsWith("https://www.autoscout24.at/lst/bmw/330?"), url);
  assert.deepEqual(asked, ["/lst/bmw/330i-e46", "/lst/bmw/330i", "/lst/bmw/330"]);
});

test("the address is asked for once and then remembered", async () => {
  const { ctx, asked } = portal(["/nissan/skyline"]);
  await autoScout24.resolveHints?.(search("Nissan Skyline R34"), ctx);
  await autoScout24.resolveHints?.(search("Nissan Skyline R34"), ctx);
  assert.deepEqual(asked, ["/lst/nissan/skyline-r34", "/lst/nissan/skyline"]);
});

test("a portal that does not answer decides nothing, and the model is asked for as it was typed", async () => {
  const { url } = await urlFor("VW Golf GTI", ["/volkswagen/golf"], ["/volkswagen/golf-gti"]);
  assert.ok(url.startsWith("https://www.autoscout24.at/lst/volkswagen/golf?"), url);
});

test("an AutoUncle page that states more offers than it shows is not the whole portal", () => {
  const card = (id: number): string =>
    `<article><h3><a href="/de/d/${String(id)}-x">Mazda MX5 132 PS</a></h3><p>26.850&nbsp;€</p></article>`;
  const page = (stated: string, cards: number): string =>
    `<h1>Mazda MX5: ${stated} Angebote im Preisvergleich</h1>${Array.from({ length: cards }, (_, i) => card(i + 1)).join("")}`;
  const url = "https://www.autouncle.de/de/gebrauchtwagen/Mazda/MX5";
  const more = autoUncle.parseList(page("1.452", 25), { url });
  const all = autoUncle.parseList(page("25", 25), { url });
  assert.equal(more.ok && more.value.hasMore, true);
  assert.equal(all.ok && all.value.hasMore, false);

  // From the second page on the heading counts pages. 177 pages are not 177 offers.
  const later = (heading: string): string => `<h1>${heading}</h1>${Array.from({ length: 25 }, (_, i) => card(i + 1)).join("")}`;
  const eighth = autoUncle.parseList(later("Seite 8 von 177: BMW 330"), { url: `${url}?page=8` });
  const lastPage = autoUncle.parseList(later("Seite 177 von 177: BMW 330"), { url: `${url}?page=177` });
  assert.equal(eighth.ok && eighth.value.hasMore, true);
  assert.equal(lastPage.ok && lastPage.value.hasMore, false);
});
