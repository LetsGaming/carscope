/** Pure statistics over observed asking prices. No I/O, no formatting. */

import { PLACEHOLDER_PRICE_BELOW_EUR } from "./hold.ts";

export const MIN_SAMPLE_FOR_TREND = 5;
export const MIN_SAMPLE_FOR_FACTOR = 15;
export const MIN_SAMPLE_FOR_CONFIDENCE = 30;
/** How far back a market report looks. The client, the route and the service share it. */
export const DEFAULT_WINDOW_MONTHS = 24;
/** Mileage below which a car counts as low-mileage, in the report and in its label. */
export const LOW_MILEAGE_KM = 90_000;
/** A group difference must clear this share of the pooled spread to be worth showing. */
export const MIN_EFFECT_FRACTION = 0.35;

export interface Observation {
  readonly baseAmount: number;
  readonly observedAt: string;
}

export interface Distribution {
  readonly n: number;
  readonly p10: number;
  readonly p25: number;
  readonly p50: number;
  readonly p75: number;
  readonly p90: number;
  readonly mean: number;
}

/** Linear interpolation between order statistics; matches numpy's default. */
export function percentile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0] as number;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const low = sorted[lo] as number;
  if (lo === hi) return low;
  return low + ((sorted[hi] as number) - low) * (pos - lo);
}

export function describe(values: readonly number[]): Distribution {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = n === 0 ? 0 : sorted.reduce((s, v) => s + v, 0) / n;
  return {
    n,
    p10: percentile(sorted, 0.1),
    p25: percentile(sorted, 0.25),
    p50: percentile(sorted, 0.5),
    p75: percentile(sorted, 0.75),
    p90: percentile(sorted, 0.9),
    mean,
  };
}

export interface MonthlyPoint extends Distribution {
  readonly month: string;
  /** False below MIN_SAMPLE_FOR_TREND; the UI renders these months faded. */
  readonly reliable: boolean;
}

const monthOf = (iso: string): string => iso.slice(0, 7);

/** What one car asked in one month. One row per car and month, never one per sighting. */
export interface CarObservation extends Observation {
  readonly vehicleId: string;
}

export interface CarHistory {
  readonly vehicleId: string;
  /** First and last day the car was for sale, ISO. */
  readonly from: string;
  readonly to: string;
  /** Asking prices over time, oldest first. */
  readonly prices: readonly (Observation & { readonly sourceId?: string })[];
  /** When each source's last advert ended; a source that is absent still lists the car. */
  readonly endedAt?: ReadonlyMap<string, string>;
}

const monthEnd = (month: string): string => {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, mon, 0, 23, 59, 59, 999)).toISOString();
};

const nextMonth = (month: string): string => {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, mon, 1)).toISOString().slice(0, 7);
};

/**
 * The price a car asked in each month it was for sale, as of the end of that month
 * or the end of its sale, whichever comes first: the lowest of the last prices of
 * the sources listing it then, or of all sources when none did. A car
 * counts once per month however often it was seen. Counting sightings made a car
 * listed for 60 days weigh as much as thirty cars listed for two, and the
 * monthly median followed whichever car stayed longest.
 */
export function monthlyObservations(
  cars: readonly CarHistory[],
  sinceIso: string,
): CarObservation[] {
  const out: CarObservation[] = [];
  for (const car of cars) {
    const first = car.prices[0];
    if (first === undefined) continue;
    // A car is priced from the day it was first seen, not from the day the portal says
    // it was listed: nothing was observed before, and a price is not carried backwards.
    const seenFrom = car.from > first.observedAt ? car.from : first.observedAt;
    const startMonth = monthOf(seenFrom < sinceIso ? sinceIso : seenFrom);
    const lastMonth = monthOf(car.to);
    for (let month = startMonth; month <= lastMonth; month = nextMonth(month)) {
      const cutoff = monthEnd(month) < car.to ? monthEnd(month) : car.to;
      const bySource = new Map<string, number>();
      for (const price of car.prices) {
        if (price.observedAt > cutoff) break;
        bySource.set(price.sourceId ?? "", price.baseAmount);
      }
      const listed = [...bySource].filter(([source]) => (car.endedAt?.get(source) ?? cutoff) >= cutoff);
      const asked = (listed.length > 0 ? listed : [...bySource]).map(([, amount]) => amount);
      const baseAmount = asked.length > 0 ? Math.min(...asked) : first.baseAmount;
      out.push({ vehicleId: car.vehicleId, baseAmount, observedAt: `${month}-01T00:00:00.000Z` });
    }
  }
  return out;
}

export interface SourcePrice {
  readonly sourceId: string;
  readonly observedAt: string;
  readonly amount: number;
  readonly currency: string;
  readonly baseAmount: number;
}

/**
 * When the price shown for a car last changed, replayed over its history (oldest
 * first) with the rule of `carPrice` in the API. A source that repeats its own
 * amount changes nothing, so a moving exchange rate is not a price change.
 */
export function lastPriceChange(
  prices: readonly SourcePrice[],
  endedAt: ReadonlyMap<string, string>,
): string | null {
  const real = prices.filter((p) => p.baseAmount >= PLACEHOLDER_PRICE_BELOW_EUR);
  const used = real.length > 0 ? real : prices;
  const times = [...new Set([...used.map((p) => p.observedAt), ...endedAt.values()])].sort();

  const bySource = new Map<string, SourcePrice>();
  let shown: number | null = null;
  let changedAt: string | null = null;
  let next = 0;
  for (const time of times) {
    for (let price = used[next]; price !== undefined && price.observedAt <= time; price = used[++next]) {
      const held = bySource.get(price.sourceId);
      if (held?.amount !== price.amount || held.currency !== price.currency) bySource.set(price.sourceId, price);
    }
    const all = [...bySource.values()];
    if (all.length === 0) continue;
    const listed = all.filter((p) => {
      const ended = endedAt.get(p.sourceId);
      return ended === undefined || time < ended;
    });
    const asked = Math.min(...(listed.length > 0 ? listed : all).map((p) => p.baseAmount));
    if (shown !== null && asked !== shown) changedAt = time;
    shown = asked;
  }
  return changedAt;
}

export function monthlySeries(observations: readonly Observation[]): MonthlyPoint[] {
  const buckets = new Map<string, number[]>();
  for (const o of observations) {
    const key = monthOf(o.observedAt);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(o.baseAmount);
    else buckets.set(key, [o.baseAmount]);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, values]) => ({
      month,
      ...describe(values),
      reliable: values.length >= MIN_SAMPLE_FOR_TREND,
    }));
}

/** A price row, `from` inclusive, `to` exclusive. Null marks the open end that collects outliers. */
export interface Band {
  readonly from: number | null;
  readonly to: number | null;
  readonly count: number;
}

export const MAX_PRICE_BANDS = 8;
export const MIN_SAMPLE_FOR_DISTRIBUTION = 10;

/**
 * At most MAX_PRICE_BANDS rows. The band doubles until the middle 80 % of the
 * prices fit beside the two open rows; what still lies outside is collected in them.
 */
export function histogram(values: readonly number[], bandSize: number): Band[] {
  if (values.length === 0 || bandSize <= 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const p10 = percentile(sorted, 0.1);
  const p90 = percentile(sorted, 0.9);
  let size = bandSize;
  while (Math.floor(p90 / size) - Math.floor(p10 / size) + 1 > MAX_PRICE_BANDS - 2) size *= 2;

  const first = Math.floor(percentile(sorted, 0) / size);
  const last = Math.floor(percentile(sorted, 1) / size);
  const within = (from: number | null, to: number | null): Band => ({
    from,
    to,
    count: sorted.filter((v) => (from === null || v >= from) && (to === null || v < to)).length,
  });
  const rows = (start: number): Band[] => {
    const low = start > first;
    const room = MAX_PRICE_BANDS - (low ? 1 : 0);
    const high = last - start + 1 > room;
    const closed = high ? room - 1 : last - start + 1;
    const end = start + closed;
    return [
      ...(low ? [within(null, start * size)] : []),
      ...Array.from({ length: closed }, (_, i) => within((start + i) * size, (start + i + 1) * size)),
      ...(high ? [within(end * size, null)] : []),
    ];
  };

  // The window with the most prices in closed rows; the lowest one wins a tie.
  const closedCount = (bands: readonly Band[]): number =>
    bands.reduce((sum, b) => sum + (b.from === null || b.to === null ? 0 : b.count), 0);
  let best = rows(first);
  for (let start = first + 1; start <= Math.floor(p90 / size); start += 1) {
    const candidate = rows(start);
    if (closedCount(candidate) > closedCount(best)) best = candidate;
  }
  return best;
}

/** The distribution of a set large enough to have a shape. */
export const priceDistribution = (values: readonly number[], bandSize: number): Band[] =>
  values.length < MIN_SAMPLE_FOR_DISTRIBUTION ? [] : histogram(values, bandSize);

export interface Factor {
  readonly key: string;
  readonly withMedian: number;
  readonly withoutMedian: number;
  readonly deltaEur: number;
  readonly nWith: number;
  readonly nWithout: number;
}

/** Whether both groups are large enough for their difference to be judged at all. */
export function factorComparable<T>(items: readonly T[], predicate: (item: T) => boolean): boolean {
  const withIt = items.filter(predicate).length;
  return withIt >= MIN_SAMPLE_FOR_FACTOR && items.length - withIt >= MIN_SAMPLE_FOR_FACTOR;
}

/**
 * Median difference between two groups. Deliberately unadjusted — it is a hint,
 * not a hedonic model — so it is suppressed entirely unless both groups clear
 * MIN_SAMPLE_FOR_FACTOR *and* the gap is large next to the pooled spread. A big
 * sample makes a tiny difference reportable, not meaningful.
 */
export function priceFactor<T>(
  key: string,
  items: readonly T[],
  price: (item: T) => number,
  predicate: (item: T) => boolean,
): Factor | null {
  if (!factorComparable(items, predicate)) return null;
  const withIt = items.filter(predicate).map(price);
  const withoutIt = items.filter((i) => !predicate(i)).map(price);
  const first = describe(withIt);
  const second = describe(withoutIt);
  const a = first.p50;
  const b = second.p50;

  const pooledSpread = ((first.p75 - first.p25) + (second.p75 - second.p25)) / 2;
  if (Math.abs(a - b) < pooledSpread * MIN_EFFECT_FRACTION) return null;

  return {
    key,
    withMedian: a,
    withoutMedian: b,
    deltaEur: Math.round(a - b),
    nWith: withIt.length,
    nWithout: withoutIt.length,
  };
}

export function relativeToMedian(price: number, median: number): number {
  if (median <= 0) return 0;
  return (price - median) / median;
}

export interface Stay {
  readonly days: number;
  /** False while the advert is still up: it lasted at least this long. */
  readonly ended: boolean;
}

/**
 * The day by which half of the adverts have ended (Kaplan-Meier). Adverts still
 * up count as "at least this long". Leaving them out, or treating them as ended,
 * both read too short. Null below the sample floor, or while fewer than half
 * can be said to have ended.
 */
export function medianStay(stays: readonly Stay[]): number | null {
  if (stays.length < MIN_SAMPLE_FOR_TREND) return null;
  const sorted = [...stays].sort((a, b) => a.days - b.days || Number(b.ended) - Number(a.ended));
  let surviving = 1;
  let atRisk = sorted.length;
  for (const stay of sorted) {
    if (stay.ended) {
      surviving *= (atRisk - 1) / atRisk;
      // The tolerance keeps an exact half from being missed by rounding.
      if (surviving <= 0.5 + 1e-9) return stay.days;
    }
    atRisk -= 1;
  }
  return null;
}

export const COMPARISON = { active: "active", year: "year", none: "none" } as const;
export type ComparisonBasis = (typeof COMPARISON)[keyof typeof COMPARISON];

export interface Comparison {
  readonly basis: ComparisonBasis;
  readonly n: number;
  readonly min: number;
  readonly p25: number;
  readonly p50: number;
  readonly p75: number;
  readonly max: number;
}

/**
 * What a price is compared with: the cars for sale now, or, when those are too
 * few for a median to mean anything, every car of the past year.
 */
export function comparisonSet(active: readonly number[], pastYear: readonly number[]): Comparison {
  const [basis, prices] = active.length >= MIN_SAMPLE_FOR_TREND
    ? [COMPARISON.active, active]
    : pastYear.length >= MIN_SAMPLE_FOR_TREND
      ? [COMPARISON.year, pastYear]
      : [COMPARISON.none, pastYear];
  const { n, p25, p50, p75 } = describe(prices);
  return { basis, n, p25, p50, p75, min: n === 0 ? 0 : Math.min(...prices), max: n === 0 ? 0 : Math.max(...prices) };
}

export function confidence(n: number): 1 | 2 | 3 | 4 | 5 {
  if (n >= 400) return 5;
  if (n >= 150) return 4;
  if (n >= MIN_SAMPLE_FOR_CONFIDENCE) return 3;
  if (n >= MIN_SAMPLE_FOR_TREND) return 2;
  return 1;
}
