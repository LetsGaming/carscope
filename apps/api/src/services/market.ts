import type { Period } from "@carscope/core";
import type { SavedSearch } from "@carscope/collector";
import {
  BODY, GEARBOX, SELLER, confidence, factorComparable, describe, priceDistribution, monthlySeries, priceFactor,
  relativeToMedian, comparisonSet, medianStay, COMPARISON, DEFAULT_WINDOW_MONTHS, LOW_MILEAGE_KM,
  type Band, type Comparison, type Criteria, type Distribution, type Factor, type MonthlyPoint,
} from "@carscope/core";
import type { VehicleRepository } from "../repositories/vehicles.ts";
import type { ResultRow } from "../repositories/filter.ts";
import { MEDIA_PREFIX } from "../routes/media.ts";

const BAND_SIZE_EUR = 4_000;
const MIN_WINDOW_MONTHS = 1;
const MAX_WINDOW_MONTHS = 120;

export interface MarketReport {
  readonly current: Distribution;
  readonly series: readonly MonthlyPoint[];
  readonly bands: readonly Band[];
  readonly factors: readonly Factor[];
  /** Features with enough cars on both sides, whether or not their difference is large enough to report. */
  readonly factorsComparable: number;
  readonly confidence: 1 | 2 | 3 | 4 | 5;
  readonly comparison: Comparison;
  /** `medianDays` is the day by which half of the adverts have ended. */
  readonly timeOnMarket: { readonly medianDays: number | null; readonly ended: number; readonly total: number };
  readonly changeYearPct: number | null;
  readonly activeCount: number;
  readonly observationCount: number;
  /**
   * Vehicles collected for this search that the search text excludes. The
   * collector verifies only the make and model, so a search for "Nissan Skyline
   * R34" stores every Skyline the portal returned; the query then requires every
   * word. Both are deliberate, and the gap between them was invisible: 45 cars
   * collected, 19 shown, and nothing saying why.
   */
  readonly excludedByText: number;
  /** Stored cars matching the search that are held back: wanted ads, placeholder prices. */
  readonly heldCount: number;
  /** Cars left out only because power, registration or mileage is not stated, for a range the search sets. */
  readonly unknownCount: number;
  /**
   * Search words read as a production period rather than as a word the advert
   * must contain. Reported so the reader can see why a car without the word is
   * in the list, and correct the search when the guess is wrong.
   */
  readonly periods: readonly Period[];
}

export interface PricedResult {
  readonly id: string;
  readonly make: string;
  readonly model: string;
  readonly variant: string | null;
  readonly firstRegistration: string | null;
  readonly mileageKm: number | null;
  readonly powerW: number | null;
  readonly gearbox: string | null;
  readonly city: string | null;
  readonly market: string;
  readonly firstSeenAt: string;
  /** When the shown price last changed; null when it never did. */
  readonly priceChangedAt: string | null;
  readonly daysListed: number;
  /** False when the figure is only how long we have been watching. */
  readonly daysListedExact: boolean;
  /** When the last advert for the car went offline; null while it is for sale. */
  readonly delistedAt: string | null;
  /** Why the car is held back, when this list is the held one. */
  readonly heldReason: string | null;
  readonly priceChangeCount: number;
  /** Null when there are too few cars to compare with. */
  readonly vsMedian: number | null;
  readonly price: number;
  readonly firstPrice: number;
  readonly photoCount: number;
  readonly thumbnail: string | null;
  readonly sources: readonly string[];
  readonly url: string;
}

export class MarketService {
  readonly #vehicles: VehicleRepository;

  constructor(vehicles: VehicleRepository) {
    this.#vehicles = vehicles;
  }

  /** The first of the searches that lists the car; an ended car counts in the list that shows ended ones. */
  searchHolding(
    searches: readonly SavedSearch[], car: { readonly id: string; readonly delistedAt: string | null },
  ): { id: string; name: string } | null {
    const found = searches.find((s) => this.#vehicles.holds(s.criteria, car.delistedAt === null, car.id));
    return found === undefined ? null : { id: found.id, name: found.name };
  }

  report(criteria: Criteria, windowMonths = DEFAULT_WINDOW_MONTHS): MarketReport {
    const since = new Date();
    const months = Math.min(MAX_WINDOW_MONTHS, Math.max(MIN_WINDOW_MONTHS, windowMonths));
    since.setMonth(since.getMonth() - months);

    const observations = this.#vehicles.observations(criteria, since.toISOString());
    const active = this.#vehicles.search(criteria, true);
    const all = this.#vehicles.search(criteria, false);
    const withoutText = criteria.text === ""
      ? active.length
      : this.#vehicles.search({ ...criteria, text: "" }, true).length;
    const activePrices = active.map((v) => v.current_price).filter((p) => p > 0);

    const cars = new Set(observations.map((o) => o.vehicleId)).size;
    const series = monthlySeries(observations);
    const current = describe(activePrices);

    return {
      current,
      series,
      bands: priceDistribution(activePrices, BAND_SIZE_EUR),
      ...factorsOf(all),
      confidence: confidence(cars),
      comparison: comparisonOf(active, all),
      timeOnMarket: timeOnMarket(all),
      changeYearPct: yearOverYear(series),
      activeCount: active.length,
      observationCount: cars,
      excludedByText: Math.max(0, withoutText - active.length),
      heldCount: this.#vehicles.search(criteria, true, true).length,
      unknownCount: Math.max(0, this.#vehicles.search(criteria, true, false, true).length - active.length),
      periods: this.#vehicles.periods(criteria, true),
    };
  }

  priced(criteria: Criteria, activeOnly: boolean, held = false): PricedResult[] {
    const rows = this.#vehicles.search(criteria, activeOnly, held);
    const comparison = comparisonOf(
      this.#vehicles.search(criteria, true),
      this.#vehicles.search(criteria, false),
    );
    const changes = this.#vehicles.priceChanges(rows.map((r) => r.id));
    return rows.map((r) => ({
      id: r.id,
      make: r.make,
      model: r.model,
      variant: r.variant,
      firstRegistration: r.first_registration,
      mileageKm: r.mileage_km,
      powerW: r.power_w,
      gearbox: r.gearbox,
      city: r.city,
      market: r.market,
      firstSeenAt: r.first_seen_at,
      priceChangedAt: changes.get(r.id) ?? null,
      daysListed: Math.max(0, r.days_listed ?? 0),
      daysListedExact: r.days_listed_exact === 1,
      delistedAt: r.delisted_at,
      heldReason: r.held_reason,
      priceChangeCount: r.price_changes,
      vsMedian: comparison.basis === COMPARISON.none ? null : relativeToMedian(r.current_price, comparison.p50),
      price: r.current_price,
      firstPrice: r.first_price ?? r.current_price,
      photoCount: r.photo_count,
      thumbnail: r.thumb_path === null ? r.thumb_url : MEDIA_PREFIX + r.thumb_path,
      sources: r.sources === null ? [] : r.sources.split(","),
      url: r.listing_url ?? "",
    }));
  }
}

/** Each factor self-suppresses below the sample floor rather than shipping a caveat. */
function factorsOf(rows: readonly ResultRow[]): Pick<MarketReport, "factors" | "factorsComparable"> {
  const price = (r: ResultRow): number => r.current_price;
  const features: readonly (readonly [string, (r: ResultRow) => boolean])[] = [
    ["coupe", (r) => r.body_style === BODY.coupe],
    ["lowMileage", (r) => r.mileage_km !== null && r.mileage_km < LOW_MILEAGE_KM],
    ["dealer", (r) => r.seller_type === SELLER.dealer],
    ["manual", (r) => r.gearbox === GEARBOX.manual],
  ];
  return {
    factors: features
      .map(([key, has]) => priceFactor(key, rows, price, has))
      .filter((f): f is Factor => f !== null),
    factorsComparable: features.filter(([, has]) => factorComparable(rows, has)).length,
  };
}

function comparisonOf(active: readonly ResultRow[], all: readonly ResultRow[]): Comparison {
  const since = new Date();
  since.setFullYear(since.getFullYear() - 1);
  const prices = (rows: readonly ResultRow[]): number[] => rows.map((r) => r.current_price).filter((p) => p > 0);
  const pastYear = all.filter((r) => r.delisted_at === null || r.delisted_at >= since.toISOString());
  return comparisonSet(prices(active), prices(pastYear));
}

function timeOnMarket(rows: readonly ResultRow[]): MarketReport["timeOnMarket"] {
  const stays = rows.map((r) => ({ days: Math.max(0, r.days_listed ?? 0), ended: r.delisted_at !== null }));
  return { medianDays: medianStay(stays), ended: stays.filter((s) => s.ended).length, total: stays.length };
}

function yearOverYear(series: readonly MonthlyPoint[]): number | null {
  const latest = series[series.length - 1];
  if (!latest?.reliable) return null;
  const target = series.find((p) => monthsBetween(p.month, latest.month) === 12);
  if (!target?.reliable || target.p50 <= 0) return null;
  return (latest.p50 - target.p50) / target.p50;
}

function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  if (ay === undefined || am === undefined || by === undefined || bm === undefined) return -1;
  return (by - ay) * 12 + (bm - am);
}
