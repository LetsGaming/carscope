import { EMPTY_CRITERIA, convert, identityKey, psToWatt, DAY_MS, HOUR_MS, type Criteria } from "@carscope/core";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OFFLINE_MARKER } from "../apps/api/src/config.ts";
import { openDatabase, transaction } from "../apps/api/src/db/index.ts";
import { SubmissionRepository } from "../apps/api/src/repositories/submissions.ts";

/** Throwaway databases that force the states the UI has to show. */
export const SCENARIOS = ["empty", "one", "few", "twelve", "notices", "many", "thousand"] as const;
/** The longest name the form accepts, without a place to break. Sorts last. */
const UNBROKEN_NAME = "Z".padEnd(80, "w");

const [dir, scenario = "few"] = process.argv.slice(2);
if (dir === undefined || !SCENARIOS.some((s) => s === scenario)) {
  throw new Error(`usage: states.ts <data-dir> ${SCENARIOS.join("|")}`);
}

const file = join(dir, "carscope.sqlite");
if (existsSync(file)) throw new Error(`${dir} already holds a database; states need an empty directory`);
const db = openDatabase(file);
// The source states need real portals enabled; the marker keeps "Suchen" from reaching them.
writeFileSync(join(dir, OFFLINE_MARKER), "");
const now = Date.now();
const ago = (days: number): string => new Date(now - days * DAY_MS).toISOString();

const criteria: Criteria = { ...EMPTY_CRITERIA, make: "Nissan", model: "Skyline" };
/** The scenarios the layout budgets are measured in. */
const budgeted = scenario === "twelve" || scenario === "notices";
// A mileage range leaves out the car without a mileage, which adds the second notice.
const first: Criteria = scenario === "notices" ? { ...criteria, mileageKm: { min: null, max: 2_000_000 } } : criteria;
const search = db.prepare("INSERT INTO searches (id, name, criteria, created_at, updated_at) VALUES (?,?,?,?,?)");
const vehicle = db.prepare(`
  INSERT INTO vehicles (id, make, model, variant, first_registration, mileage_km, power_w, gearbox,
    seller_type, market, city, identity_key, description, first_listed_at, first_seen_at, last_seen_at,
    delisted_at, held_reason)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const listing = db.prepare(`
  INSERT INTO listings (id, vehicle_id, source_id, source_listing_id, url, title, first_seen_at, last_seen_at, delisted_at)
  VALUES (?,?,?,?,?,?,?,?,?)`);
const price = db.prepare(`
  INSERT INTO price_snapshots (vehicle_id, observed_at, source_id, amount, currency, base_amount, rate)
  VALUES (?,?,?,?,?,?,?)`);
const run = db.prepare(`
  INSERT INTO runs (source_id, search_id, started_at, finished_at, fetched, kept, created, merged, delisted, status, note)
  VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
const setting = db.prepare("INSERT INTO source_settings (id, enabled, updated_at) VALUES (?,1,?)");

interface Car {
  readonly variant: string;
  readonly city: string;
  readonly seenDays: number;
  readonly endedDays?: number;
  readonly held?: string;
  readonly mileageKm: number | null;
  /** One list of [days ago, EUR] per portal. */
  readonly portals: Readonly<Record<string, readonly (readonly [number, number])[]>>;
}

function add(id: string, car: Car): void {
  const last = car.endedDays === undefined ? ago(0) : ago(car.endedDays);
  const registration = "1999-04";
  vehicle.run(
    id, "Nissan", "Skyline", car.variant, registration, car.mileageKm, psToWatt(280), "manual", "private", "DE",
    car.city,
    identityKey({ make: "Nissan", model: "Skyline", firstRegistration: registration, mileageKm: car.mileageKm, market: "DE", sellerName: null }),
    "Import aus Japan, Besichtigung nach Absprache.", null, ago(car.seenDays), last,
    car.endedDays === undefined ? null : last, car.held ?? null,
  );
  for (const [source, points] of Object.entries(car.portals)) {
    listing.run(`${id}-${source}`, id, source, `${id}-${source}`, `https://example.invalid/${id}`,
      `Nissan Skyline ${car.variant}`, ago(car.seenDays), last, car.endedDays === undefined ? null : last);
    for (const [days, eur] of points) {
      const money = convert(eur, "EUR", 1);
      price.run(id, ago(days), source, money.amount, money.currency, money.baseAmount, money.rate);
    }
  }
}

const FEW: readonly Car[] = [
  { variant: "GT-T", city: "Hamburg", seenDays: 40, mileageKm: 89_000, portals: { kleinanzeigen: [[40, 39_900], [3, 37_500]] } },
  { variant: "GT-R V-Spec II Nür Midnight Purple III Originalzustand mit japanischem Scheckheft", city: "Villingen-Schwenningen", seenDays: 12, mileageKm: 41_200, portals: { autoscout24: [[12, 189_000]] } },
  { variant: "25GT Turbo", city: "Passau", seenDays: 70, mileageKm: null, portals: { kleinanzeigen: [[70, 44_999]], autoscout24: [[69, 45_999]] } },
  { variant: "GT-T Coupé", city: "Neu-Ulm", seenDays: 0, mileageKm: 120_500, portals: { autouncle: [[0, 32_900]] } },
  { variant: "GT-T", city: "Köln", seenDays: 200, endedDays: 90, mileageKm: 99_000, portals: { autoscout24: [[200, 36_000]] } },
  { variant: "GT-T", city: "Berlin", seenDays: 150, endedDays: 60, mileageKm: 130_000, portals: { autoscout24: [[150, 31_000]] } },
  { variant: "GT-T", city: "Bremen", seenDays: 5, held: "wanted", mileageKm: null, portals: { kleinanzeigen: [[5, 123]] } },
];

const generated = (n: number): readonly Car[] =>
  Array.from({ length: n }, (_, i) => ({
    variant: "GT-T", city: "München", seenDays: 1 + (i % 90), mileageKm: 40_000 + i * 700,
    portals: { autoscout24: [[1 + (i % 90), 28_000 + ((i * 937) % 24_000)] as const] },
  }));

transaction(db, () => {
  search.run("s1", "Skyline R34", JSON.stringify(first), ago(300), ago(0));
  search.run("s2", "Stagea Kombi mit sehr langem Namen für die Seitenleiste", JSON.stringify({ ...criteria, model: "Stagea" }), ago(100), ago(0));
  // The layout budgets are set for two searches.
  if (!budgeted) {
    search.run("s3", UNBROKEN_NAME, JSON.stringify(criteria), ago(50), ago(0));
  }

  const cars = scenario === "empty" ? [] : scenario === "one" ? FEW.slice(0, 1) : scenario === "few" ? FEW
    : scenario === "thousand" ? [...FEW, ...generated(1000)]
    : scenario === "twelve" ? [...FEW, ...generated(8)]
    // One more car makes up for the one the range leaves out; the held one states its mileage to stay counted.
    : scenario === "notices" ? [...FEW, ...generated(9), { variant: "GT-T", city: "Kiel", seenDays: 5, held: "wanted", mileageKm: 90_000, portals: { kleinanzeigen: [[5, 123] as const] } }]
    : [...FEW, ...generated(200)];
  cars.forEach((car, i) => add(`car-${String(i)}`, car));

  // mock: fresh. kleinanzeigen: stale. autoscout24: failed after a good run. autouncle: never run.
  for (const id of ["mock", "kleinanzeigen", "autoscout24", "autouncle"]) setting.run(id, ago(1));
  const record = (source: string, hours: number, status: string, note: string | null): void => {
    const at = new Date(now - hours * HOUR_MS).toISOString();
    run.run(source, "s1", at, at, 4, 4, 0, 0, 0, status, note);
  };
  record("mock", 1, "ok", null);
  record("kleinanzeigen", 72, "ok", null);
  record("autoscout24", 30, "ok", null);
  record("autoscout24", 2, "blocked", "Das Portal hat mit einer Bot-Prüfung geantwortet.");
});

// What the owner finds in the review queue.
const submissions = new SubmissionRepository(db);
if (!budgeted) submissions.add(UNBROKEN_NAME, { ...criteria, markets: ["AT"] });
submissions.add("Silvia S15", { ...EMPTY_CRITERIA, make: "Nissan", model: "Silvia" });
submissions.add("Vorschlag mit einem sehr langen Namen für die schmale Ansicht", { ...criteria, markets: ["DE", "AT"] });

db.close();
