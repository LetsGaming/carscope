import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MARKET, emptyCriteria, isAttributeMatch, isCertainMatch, isSamePlaceMatch, psToWatt, type MatchInput } from "@carscope/core";
import { autoUncle } from "@carscope/collector";
import { domListings } from "../../packages/collector/src/adapters/autouncle.ts";

const cards = readFileSync(new URL("../fixtures/autouncle-cards-2026-12-22.html", import.meta.url), "utf8");
const [german, austrian, swiss] = [
  ...domListings(cards, "https://www.autouncle.de/de/gebrauchtwagen/Nissan/Skyline"),
];

test("a card states its title, variant, year, mileage, power and gearbox, and all of them are read", () => {
  assert.equal(german?.title, "Nissan Skyline 280 PS | Seltenes Fahrzeug");
  assert.deepEqual(
    {
      variant: german?.attributes.variant, year: german?.attributes.firstRegistration, km: german?.attributes.mileageKm,
      power: german?.attributes.powerW, gearbox: german?.attributes.gearbox, fuel: german?.attributes.fuel,
      model: german?.attributes.model, price: german?.price,
    },
    {
      variant: "R33 GTR Serie 3", year: "1997", km: 99_000, power: psToWatt(280), gearbox: "manual", fuel: "petrol",
      model: "Skyline", price: 60_000,
    },
  );
});

test("a card of another country is a card: its link and its way of writing a price and a mileage are read", () => {
  assert.equal(austrian?.sourceListingId, "14683661");
  assert.equal(austrian?.price, 35_000);
  assert.equal(austrian?.attributes.mileageKm, 102_000);
  assert.equal(swiss?.attributes.mileageKm, 123_000);
});

test("a price in another currency is held back instead of being read as euros", () => {
  assert.equal(swiss?.price, 0);
});

test("the site is asked for a make as it was typed, and the cards are stored under its full name", () => {
  // Recorded on 23 Dec 2026: Volkswagen/Golf answers with the list of models, VW/Golf with the model's page.
  const spec = autoUncle.buildQuery({ ...emptyCriteria(), text: "VW Golf GTI" }, 1, { market: MARKET.de, hints: {} });
  assert.equal(spec.url, "https://www.autouncle.de/de/gebrauchtwagen/VW/Golf");
  const golf = cards.replaceAll("Nissan Skyline", "Volkswagen Golf");
  assert.equal(domListings(golf, spec.url)[0]?.attributes.make, "Volkswagen");
});

test("a card is kept when the page writes the model differently from the search", () => {
  const page = (model: string): string => cards.replaceAll("Nissan Skyline", model);
  assert.equal(domListings(page("Honda S 2000"), "https://www.autouncle.de/de/gebrauchtwagen/Honda/S2000").length, 3);
  assert.equal(domListings(page("BMW 330"), "https://www.autouncle.de/de/gebrauchtwagen/BMW/330i").length, 3);
  assert.equal(domListings(page("BMW M3"), "https://www.autouncle.de/de/gebrauchtwagen/Nissan/Skyline").length, 0);
});

const stock = (over: Partial<MatchInput>): MatchInput => ({
  make: "Mazda", model: "MX5", firstRegistration: "2026-06", mileageKm: 12, market: MARKET.de, sellerName: null,
  priceBase: 28_880, imageHash: null, powerW: psToWatt(136), title: "Mazda MX5 Exclusive-Line 136 PS | Superpreis",
  city: "Hamburg", postalCode: "21079", sellerType: null, ...over,
});

test("two new cars of different trim in one town are a dealer's stock, not one car posted twice", () => {
  const other = stock({ priceBase: 32_880, firstRegistration: "2026-11", title: "Mazda MX5 Homura-Line 136 PS | Guter Preis" });
  assert.equal(isSamePlaceMatch(stock({}), other), false);
});

test("new cars that are worded alike but priced differently are a dealer's stock", () => {
  const homura = stock({ title: "Mazda MX5 Homura-Line 132 PS | Fairer Preis", mileageKm: 5, priceBase: 35_600, firstRegistration: "2026-10", seenYear: 2026 });
  assert.equal(isSamePlaceMatch(homura, { ...homura, priceBase: 35_700 }), false);
  assert.equal(isSamePlaceMatch(homura, { ...homura }), true);
});

test("an advert posted again word for word is one car even when its odometer says next to nothing", () => {
  const first = stock({ make: "BMW", model: "330i", title: "330i e46 Tausch", mileageKm: 350, priceBase: 5_500, firstRegistration: "2002-07", powerW: null, seenYear: 2026 });
  assert.equal(isSamePlaceMatch(first, { ...first, priceBase: 4_500 }), true);
});

test("a price that no advert states is not a price two adverts share", () => {
  const unpriced = stock({ priceBase: 0, mileageKm: 25_000, gearbox: "automatic", postalCode: null, city: null });
  assert.equal(isAttributeMatch(unpriced, { ...unpriced, mileageKm: 25_200 }), false);
  assert.equal(isCertainMatch(unpriced, { ...unpriced }), false);
});
