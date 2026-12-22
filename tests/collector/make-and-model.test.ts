import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CURRENCY, MARKET, containsName, emptyCriteria, isAttributeMatch, isCertainMatch, modelAgrees, modelTerms,
  type MatchInput, type RawListing,
} from "@carscope/core";
import { applyUnsupported, autoScout24, kleinanzeigen } from "@carscope/collector";

const advert = (title: string, attributes: RawListing["attributes"] = {}): RawListing => ({
  sourceListingId: title, url: "https://example.invalid/1", title, price: 10_000,
  currency: CURRENCY.eur, photoUrls: [], attributes,
});
const search = (text: string) => ({ ...emptyCriteria(), text });
const kept = (adapter: typeof kleinanzeigen, text: string, listings: readonly RawListing[]): string[] =>
  applyUnsupported(adapter, search(text), listings).kept.map((l) => l.title);

test("a make is the same make however the portal writes it", () => {
  const golf = advert("Volkswagen Golf VIII GTI", { make: "Volkswagen", model: "Golf" });
  assert.deepEqual(kept(autoScout24, "VW Golf GTI", [golf]), [golf.title]);
});

test("a model name is the same name however it is spaced", () => {
  const cars = [
    advert("Honda S 2000 2.0i", { make: "Honda", model: "S 2000" }),
    advert("Mazda MX 5 NA", { make: "Mazda" }),
    advert("Mazda MX5 Cabrio", { make: "Mazda" }),
  ];
  assert.equal(kept(autoScout24, "Honda S2000", cars.slice(0, 1)).length, 1);
  assert.equal(kept(kleinanzeigen, "Mazda MX-5", cars.slice(1)).length, 2);
});

test("a generation code or a body style between make and model does not hide the model", () => {
  const cars = ["BMW E46 330i Limousine", "BMW Touring 330i", "E46 330i Coupé", "Golf 7 GTI VW Volkswagen Audi A3"]
    .map((title) => advert(title, { make: title.includes("Golf") ? "Volkswagen" : "BMW" }));
  assert.equal(kept(kleinanzeigen, "BMW 330i E46", cars.slice(0, 3)).length, 3);
  assert.equal(kept(kleinanzeigen, "VW Golf GTI", cars.slice(3)).length, 1);
});

test("a model filed under its family, or written with its generation, is that model", () => {
  assert.equal(modelAgrees("330", modelTerms("330i")), true);
  assert.equal(modelAgrees("Golf Plus", modelTerms("Golf")), true);
  assert.equal(containsName("VW GOLF8 GTI", "Golf"), true);
  assert.equal(containsName("Golfplatz in der Nähe", "Golf"), false);
});

test("a coupé or a convertible carries a C in its code and is still that model; all-wheel drive is another one", () => {
  assert.equal(containsName("BMW 330 Ci Cabrio", "330i"), true);
  assert.equal(containsName("BMW e46 330Ci individual", "330i"), true);
  assert.equal(containsName("BMW 330 330xi touring", "330i"), false);
  assert.equal(containsName("BMW 330 330d Touring", "330i"), false);
});

test("letters alone are never joined into a name", () => {
  assert.equal(containsName("Golf GT Individual", "GTI"), false);
  assert.equal(containsName("330 C i Edition", "330ci"), true);
});

test("an advert that names another model first, or says what the car is not, is not the model", () => {
  const cars = [
    advert("Nissan Stagea RS4 250t AWD Turbo jdm skyline V6", { make: "Nissan" }),
    advert("MAZDA 121 DA Oldtimer H-Zulassung (no MX-5)", { make: "Mazda" }),
  ];
  assert.deepEqual(kept(kleinanzeigen, "Nissan Skyline", cars.slice(0, 1)), []);
  assert.deepEqual(kept(kleinanzeigen, "Mazda MX-5", cars.slice(1)), []);
});

test("kleinanzeigen takes the make from the query it was asked, and the model only when the title offers it", () => {
  const page = (title: string): string =>
    `<article data-adid="1" data-href="/s-anzeige/x/1"><script type="application/ld+json">${JSON.stringify({ "@type": "ImageObject", title })}</script><p>6.000 €</p></article>`;
  const url = "https://www.kleinanzeigen.de/s-autos/nissan/anzeige:angebote/nissan-skyline/k0c216+autos.marke_s:nissan+autos.model_s:skyline";
  const read = (title: string): RawListing["attributes"] | undefined => {
    const parsed = kleinanzeigen.parseList(page(title), { url });
    return parsed.ok ? parsed.value.listings[0]?.attributes : undefined;
  };
  assert.equal(read("Skyline R34 GTT")?.make, "Nissan");
  assert.equal(read("Skyline R34 GTT")?.model, "Skyline");
  assert.equal(read("Nissan Stagea RS4 jdm skyline V6")?.model, undefined);
});

const car = (over: Partial<MatchInput>): MatchInput => ({
  make: "Mazda", model: "MX-5", firstRegistration: "2026-06", mileageKm: 5, market: MARKET.at, sellerName: null,
  priceBase: 35_600, imageHash: null, powerW: 97_000, title: "Mazda MX-5 1.5 G132 HOMURA", gearbox: "manual",
  city: "Bad Radkersburg", postalCode: "8490", sellerType: "dealer", ...over,
});

test("two new cars at one list price are one car only where they stand in the same place", () => {
  assert.equal(isCertainMatch(car({}), car({ postalCode: "4600", city: "Wels" })), false);
  assert.equal(isCertainMatch(car({}), car({})), true);
  assert.equal(isAttributeMatch(car({}), car({ priceBase: 35_700 })), false, "a new car at another price is another car");
});

test("rounding on one car does not move it to another town", () => {
  const used = car({ mileageKm: 1_830, priceBase: 33_990, firstRegistration: "2026-04" });
  const elsewhere = car({ mileageKm: 1_900, priceBase: 33_990, firstRegistration: "2026-06", postalCode: "5020", city: "Salzburg" });
  assert.equal(isAttributeMatch(used, elsewhere), false);
  assert.equal(isAttributeMatch(used, { ...elsewhere, postalCode: "8490", city: "Bad Radkersburg" }), true);
});
