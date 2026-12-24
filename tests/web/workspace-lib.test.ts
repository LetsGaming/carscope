import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_CRITERIA } from "@carscope/core";
import { sourceState, summarise } from "../../apps/web/src/lib/sourceState.ts";
import { criteriaSummary } from "../../apps/web/src/lib/criteriaSummary.ts";
import { rebaseCriteria, sameCriteria } from "../../apps/web/src/lib/searchForm.ts";
import { position, priceScale } from "../../apps/web/src/lib/priceScale.ts";
import { portalRows } from "../../apps/web/src/lib/portalRows.ts";
import { byChange, changeMark, changeSummary, nextVisit, readVisit } from "../../apps/web/src/lib/useLastVisit.ts";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const source = {
  enabled: true, finishedAt: "2026-12-08T11:00:00Z", lastOkAt: "2026-12-08T11:00:00Z",
  fetched: 4, consecutiveFailures: 0,
};

test("old data never counts as current", () => {
  assert.equal(sourceState(source, NOW), "fresh");
  assert.equal(sourceState({ ...source, finishedAt: "2026-12-05T11:00:00Z", lastOkAt: "2026-12-05T11:00:00Z" }, NOW), "stale");
  assert.equal(sourceState({ ...source, consecutiveFailures: 1 }, NOW), "failed");
  assert.equal(sourceState({ ...source, finishedAt: null, lastOkAt: null }, NOW), "never");
  assert.equal(sourceState({ ...source, fetched: 0 }, NOW), "empty");
  assert.equal(sourceState({ ...source, enabled: false }, NOW), "off");
});

test("the header names each state that occurs", () => {
  assert.equal(summarise([source, { ...source, consecutiveFailures: 2 }], NOW), "1 aktuell, 1 gestört");
  assert.equal(summarise([{ ...source, enabled: false }], NOW), "keine Quelle aktiv");
});

test("the closed form says what is being filtered", () => {
  assert.equal(
    criteriaSummary({ ...EMPTY_CRITERIA, markets: ["DE", "NL"], priceEur: { min: 25000, max: null }, registrationYear: { min: 1998, max: 2002 } }),
    "DE NL, ab 25.000 €, EZ 1998–2002",
  );
});

test("one far outlier does not squeeze the other prices together", () => {
  const scale = priceScale({ basis: "active", n: 6, min: 31_000, p25: 33_700, p50: 36_750, p75: 43_900, max: 189_000 });
  assert.ok(scale);
  assert.ok(scale.to < 70_000);
  assert.equal(position(scale, 189_000).outside, "above");
  assert.equal(position(scale, 36_750).outside, null);
  assert.equal(priceScale({ basis: "none", n: 1, min: 1, p25: 1, p50: 1, p75: 1, max: 1 }), null);
});

test("a price under the scale is marked, and equal prices still give a scale", () => {
  const scale = priceScale({ basis: "active", n: 5, min: 30_000, p25: 30_000, p50: 30_000, p75: 30_000, max: 30_000 });
  assert.ok(scale);
  assert.ok(scale.to > scale.from);
  assert.equal(position(scale, 30_000).percent, 50);
  assert.deepEqual(position(scale, 100), { percent: 0, outside: "below" });
});

test("the summary names every criterion that narrows a search", () => {
  assert.equal(
    criteriaSummary({ ...EMPTY_CRITERIA, bodyStyle: "wagon", excludeDamaged: true, radiusKm: 100 }),
    "alle Länder, Kombi, ohne Unfallwagen, Umkreis 100 km ohne PLZ",
  );
});

const stored = { ...EMPTY_CRITERIA, text: "Skyline", markets: ["DE", "AT"] as const };
const copy = () => ({
  ...stored, markets: [...stored.markets],
  priceEur: { min: null, max: null }, mileageKm: { min: null, max: null },
  registrationYear: { min: null, max: null }, powerPs: { min: null, max: null },
});
const ownerCopy = () => ({ ...copy(), postalCode: "20095", radiusKm: 100 });

test("an emptied field or a country ticked again is not an edit", () => {
  const form = { ...copy(), markets: ["AT", "DE"] as ("AT" | "DE")[], postalCode: "" };
  assert.equal(sameCriteria(form, copy()), true);
  assert.equal(sameCriteria({ ...copy(), text: "Stagea" }, copy()), false);
});

test("an untouched form takes the newly read search", () => {
  assert.deepEqual(rebaseCriteria(copy(), copy(), ownerCopy()), ownerCopy());
});

test("an edited form keeps its edits and gains the location it never had", () => {
  const form = { ...copy(), text: "Stagea" };
  assert.deepEqual(rebaseCriteria(form, copy(), ownerCopy()), { ...form, postalCode: "20095", radiusKm: 100 });
});

test("a typed location is kept, and a logout takes the stored one away", () => {
  const typed = { ...copy(), postalCode: "80331" };
  assert.equal(rebaseCriteria(typed, copy(), ownerCopy()).postalCode, "80331");
  const edited = { ...ownerCopy(), text: "Stagea" };
  assert.deepEqual(rebaseCriteria(edited, ownerCopy(), copy()), { ...edited, postalCode: null, radiusKm: null });
});

const AT = new Date("2026-12-08T12:00:00.000Z");
const hoursBefore = (hours: number): string => new Date(AT.getTime() - hours * 3_600_000).toISOString();

test("a first visit has nothing to compare with", () => {
  assert.deepEqual(nextVisit(null, AT), { visitAt: AT.toISOString(), since: null });
});

test("a return within six hours is the same visit", () => {
  const stored = { visitAt: hoursBefore(5), since: hoursBefore(50) };
  assert.deepEqual(nextVisit(stored, AT), stored);
});

test("a later return compares with the visit before it", () => {
  assert.deepEqual(
    nextVisit({ visitAt: hoursBefore(6), since: null }, AT),
    { visitAt: AT.toISOString(), since: hoursBefore(6) },
  );
});

test("a damaged stored visit counts as none", () => {
  for (const raw of [null, "", "{", "null", "7", "{}", '{"visitAt":"yesterday","since":null}', '{"visitAt":"2026-12-08T12:00:00.000Z","since":5}']) {
    assert.equal(readVisit(raw), null, String(raw));
  }
  const visit = { visitAt: hoursBefore(1), since: hoursBefore(30) };
  assert.deepEqual(readVisit(JSON.stringify(visit)), visit);
});

test("a row is marked new before it is marked as repriced, and not at all on a first visit", () => {
  const car = { firstSeenAt: hoursBefore(2), priceChangedAt: hoursBefore(1) };
  assert.equal(changeMark(car, null), null);
  assert.equal(changeMark(car, hoursBefore(3)), "Neu");
  assert.equal(changeMark({ ...car, firstSeenAt: hoursBefore(100) }, hoursBefore(3)), "Preis geändert");
  assert.equal(changeMark(car, AT.toISOString()), null);
  assert.equal(changeMark({ firstSeenAt: hoursBefore(100), priceChangedAt: null }, hoursBefore(3)), null);
});

test("the car page lists one row per portal, the price of the car first", () => {
  const advert = (sourceId: string, price: number, delistedAt: string | null, url = sourceId) =>
    ({ sourceId, price, delistedAt, url, title: "advert", firstSeenAt: "2026-01-01" });
  const rows = portalRows([
    advert("a", 31_000, null), advert("b", 20_000, "2026-02-01"),
    advert("c", 29_000, "2026-02-01", "old"), advert("c", 29_000, null, "new"),
  ]);
  assert.deepEqual(rows.map((r) => [r.sourceId, r.price, r.endedAt]),
    [["c", 29_000, null], ["a", 31_000, null], ["b", 20_000, "2026-02-01"]]);
  assert.deepEqual(rows[0]?.urls, ["new", "old"]);
  assert.equal(rows[0]?.titles.length, 2);
});

const SINCE = "2026-12-01T00:00:00Z";
const fresh = { id: "new", firstSeenAt: "2026-12-02T00:00:00Z", priceChangedAt: null };
const repriced = { id: "priced", firstSeenAt: "2026-11-01T00:00:00Z", priceChangedAt: "2026-12-03T00:00:00Z" };
const same = { id: "same", firstSeenAt: "2026-11-01T00:00:00Z", priceChangedAt: null };

test("the list counts what changed, and says nothing otherwise", () => {
  assert.equal(changeSummary([fresh, fresh, repriced, same], SINCE), "2 neu, 1 Preis geändert");
  assert.equal(changeSummary([repriced, repriced], SINCE), "2 Preise geändert");
  assert.equal(changeSummary([same], SINCE), null);
  assert.equal(changeSummary([fresh, repriced], null), null);
});

test("changes first puts new cars before changed prices", () => {
  assert.deepEqual([same, repriced, fresh].sort(byChange(SINCE)).map((c) => c.id), ["new", "priced", "same"]);
});

test("a range from a value to the same value names it once", () => {
  assert.equal(criteriaSummary({ ...EMPTY_CRITERIA, markets: ["DE"], powerPs: { min: 280, max: 280 } }), "DE, 280 PS");
});
