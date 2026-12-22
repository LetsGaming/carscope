import { test } from "node:test";
import assert from "node:assert/strict";
import { CURRENCY, type RawListing } from "@carscope/core";
import { sellerStandIns, withoutContacts, withoutContactsInText, withoutPersonalData as clear } from "../../apps/api/src/bench/universe.ts";

const withoutPersonalData = (listing: RawListing, standIn = sellerStandIns()): RawListing => clear(listing, standIn);

const advert = (over: Partial<RawListing>, attributes: RawListing["attributes"] = {}): RawListing => ({
  sourceListingId: "3605866403",
  url: "https://www.kleinanzeigen.de/s-anzeige/honda-s2000/3605866403-216-1234",
  title: "Honda S2000",
  price: 34000,
  currency: CURRENCY.eur,
  photoUrls: [],
  ...over,
  attributes,
});

test("a phone number or an address in the advert text does not reach the fixtures", () => {
  assert.equal(withoutContacts("Telefon: 0178 3589564, abends"), "Telefon: [Telefon], abends");
  assert.equal(withoutContacts("WhatsApp +49 152 16992241"), "WhatsApp [Telefon]");
  assert.equal(withoutContacts("Mail an max.muster@example.org bitte"), "Mail an [E-Mail] bitte");
});

test("a number glued to a word, or written without its leading zero, is found in free text", () => {
  for (const text of ["Tel0178 3589564", "WhatsApp+49 152 16992241", "49 152 16992241", "0 178 358 95 64", "(0178) 358-9564"]) {
    const cleaned = withoutContactsInText(text);
    assert.ok(!/\d{4}/.test(cleaned), `${text} became ${cleaned}`);
  }
});

test("a number in a title is found without its plus or zero, and with a gap after the zero", () => {
  for (const text of ["Golf GTI 49 178 3589564", "Golf GTI 0 178 358 95 64", "Golf GTI 178 3589564 anrufen"]) {
    assert.ok(!/\d{4}/.test(withoutContacts(text)), `${text} became ${withoutContacts(text)}`);
  }
});

test("a number next to a price or a date does not hide behind it", () => {
  assert.equal(withoutContactsInText("0178.3589564"), "[Telefon]");
  assert.equal(withoutContactsInText("150.000 0178 3589564"), "150.000 [Telefon]");
  assert.equal(withoutContactsInText("08/28 0178 3589564"), "08/28 [Telefon]");
  assert.equal(withoutContacts("TÜV 08/28 Tel 0178 3589564"), "TÜV 08/28 Tel [Telefon]");
});

test("a number written like a price or a date is still a number when it is dialled", () => {
  for (const text of ["089.123.456", "0178 358.956.401", "0178 35/89 564", "+49 178 358.956"]) {
    const cleaned = withoutContactsInText(text);
    assert.ok(!/\d{3}/.test(cleaned), `${text} became ${cleaned}`);
  }
});

test("an AutoScout24 address of another country is cleared the same way, and an unknown shape keeps only the id", () => {
  const dutch = withoutPersonalData(advert({
    sourceListingId: "59e30c22-23b4-4f6e-9d0a-1b2c3d4e5f60",
    title: "Honda S 2000 bel 0178 3589564",
    url: "https://www.autoscout24.nl/aanbod/honda-s-2000-bel-0178-3589564-benzine-59e30c22-23b4-4f6e-9d0a-1b2c3d4e5f60",
  }));
  assert.ok(!dutch.url.includes("3589564"), dutch.url);
  assert.ok(dutch.url.startsWith("https://www.autoscout24.nl/aanbod/honda-s-2000"), dutch.url);

  const odd = withoutPersonalData(advert({
    sourceListingId: "abc", title: "Honda", url: "https://www.autoscout24.fr/offres/appelez-0178-3589564",
  }));
  assert.equal(odd.url, "https://www.autoscout24.fr/abc");
});

test("the advert text in an AutoScout24 address is rebuilt from the cleared title", () => {
  const cleaned = withoutPersonalData(advert({
    title: "Honda S 2000 anrufen 0178 3589564",
    url: "https://www.autoscout24.de/angebote/honda-s-2000-anrufen-0178-3589564-benzin-59e30c22-23b4-4f6e-9d0a-1b2c3d4e5f60",
  }));
  assert.ok(!cleaned.url.includes("3589564"), cleaned.url);
  assert.ok(cleaned.url.endsWith("-59e30c22-23b4-4f6e-9d0a-1b2c3d4e5f60"), "the advert id in the address is kept");
});

test("figures that describe the car stay as they are", () => {
  for (const text of [
    "EZ 03/2003, 92.000 km, 177 kW, TÜV 02/2028, Preis 34.000",
    "BMW E46 330i TÜV 08/28 150.000 km",
    "VW Golf 7 GTI 2.0 TSI 2019 85.000 km",
    "Honda S2000 2.0i 240 PS 2003",
  ]) {
    assert.equal(withoutContacts(text), text);
  }
  assert.equal(withoutContactsInText("TÜV 08/28 150.000 km, Preis 12.500"), "TÜV 08/28 150.000 km, Preis 12.500");
});

test("the title, the variant, the description and the address of an advert are all cleared", () => {
  const cleaned = withoutPersonalData(advert(
    {
      title: "Honda S2000 Tel 0178 3589564",
      url: "https://www.kleinanzeigen.de/s-anzeige/honda-s2000-tel-0178-3589564/3605866403-216-1234",
    },
    { variant: "2.0i anrufen 01521 6992241", description: "Fragen an max@example.org", sellerName: "Max Muster" },
  ));

  const everything = JSON.stringify(cleaned);
  for (const secret of ["3589564", "6992241", "example.org", "Max Muster"]) {
    assert.ok(!everything.includes(secret), `${secret} is still there`);
  }
  assert.ok(cleaned.url.endsWith("/3605866403-216-1234"), "the advert number in the address is kept");
  assert.ok(cleaned.url.includes("/s-anzeige/honda-s2000-tel"), "the address still starts with the title");
});

test("the same seller keeps the same stand-in, so adverts of one seller still compare equal", () => {
  const standIn = sellerStandIns();
  const one = withoutPersonalData(advert({}, { sellerName: "Autohaus Nord" }), standIn);
  const two = withoutPersonalData(advert({ sourceListingId: "2" }, { sellerName: "AUTOHAUS NORD" }), standIn);
  const other = withoutPersonalData(advert({ sourceListingId: "3" }, { sellerName: "Müller" }), standIn);
  assert.equal(one.attributes.sellerName, two.attributes.sellerName);
  assert.notEqual(one.attributes.sellerName, other.attributes.sellerName);
  assert.equal(one.attributes.sellerName, "seller 1", "a stand-in says nothing about the name");
});