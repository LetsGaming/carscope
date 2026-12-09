import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_CRITERIA, matchesText, modelAgrees, modelTerms, type Criteria, type RawListing } from "@carscope/core";
import { kleinanzeigen } from "@carscope/collector";
import { applyUnsupported } from "../../packages/collector/src/filter.ts";

const SEARCH: Criteria = { ...EMPTY_CRITERIA, text: "Nissan Skyline" };

const listing = (title: string): RawListing => ({
  sourceListingId: "1",
  url: "https://www.kleinanzeigen.de/s-anzeige/x/1-216-1",
  title,
  price: 38000,
  currency: "EUR",
  photoUrls: [],
  attributes: {},
});

test("one typo in the model word still matches", () => {
  assert.ok(matchesText("Nissan Skylin R34 GTT", ["nissan", "skyline"]));
  assert.ok(modelAgrees("Skylin", modelTerms("skyline")));
});

test("the collector keeps a Skyline advert with a typo and still drops a Stagea", () => {
  const { kept, dropped } = applyUnsupported(kleinanzeigen, SEARCH, [
    listing("Nissan Skylin R34 GTT"),
    { ...listing("Nissan Stagea RS4 250t AWD Turbo jdm skyline V6"), sourceListingId: "2" },
  ]);
  assert.deepEqual(kept.map((l) => l.sourceListingId), ["1"]);
  assert.equal(dropped.length, 1);
});

test("a different short or long word is not a typo", () => {
  assert.equal(matchesText("Nissan Stagea RS4", ["nissan", "skyline"]), false);
  assert.equal(matchesText("Nissan R34 GTT", ["nissan", "skyline"]), false);
  assert.equal(modelAgrees("Silvia", modelTerms("skyline")), false);
});

test("buyers' adverts are not read as cars", () => {
  const article = (id: string, title: string): string =>
    `<article class="aditem" data-adid="${id}" data-href="/s-anzeige/x/${id}-216-1">`
    + `<script type="application/ld+json">{"@context":"https://schema.org","@type":"ImageObject","title":"${title}"}</script>`
    + `<span>38.000 €</span></article>`;
  const body = [
    article("101", "[Suche] Nissan Skyline R34 GTT"),
    article("102", "Ankauf JDM Nissan Skyline R34"),
    article("103", "Nissan Skyline R34 GTT"),
  ].join("");
  const parsed = kleinanzeigen.parseList(body, { url: "https://www.kleinanzeigen.de/s-autos/nissan/k0c216" });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value.listings.map((l) => l.sourceListingId), ["103"]);
});
