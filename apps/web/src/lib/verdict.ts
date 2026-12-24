import { COMPARISON, type Comparison } from "@carscope/core";
import { eur } from "./format.ts";

export interface Verdict {
  /** "1.200 € über dem Median", or "Am Median"; with "Zuletzt" before it for an ended advert. */
  readonly distance: string;
  /** The quarter or half of the set the price lies in. */
  readonly zone: string;
  /** Only a price outside the middle half carries a colour. */
  readonly tone: "under" | "over" | null;
}

/** Within this share of the median a price counts as the median itself. */
const AT_MEDIAN = 0.01;

/** Where a price stands in its comparison set; null where the set is too small for a median. */
export function verdict(price: number, c: Comparison, ended = false): Verdict | null {
  if (c.basis === COMPARISON.none) return null;
  const diff = price - c.p50;
  const now = Math.abs(diff) < c.p50 * AT_MEDIAN
    ? "Am Median"
    : `${eur(Math.abs(diff))} ${diff < 0 ? "unter" : "über"} dem Median`;
  // An ended advert has no price now, only a last one.
  const distance = ended ? `Zuletzt ${now.replace("Am", "am")}` : now;
  if (price < c.p25) return { distance, zone: "im günstigsten Viertel", tone: "under" };
  if (price > c.p75) return { distance, zone: "im teuersten Viertel", tone: "over" };
  return { distance, zone: "in der mittleren Hälfte", tone: null };
}

/** The set a comparison rests on, in the dative: "aus …", "verglichen mit …". */
export function comparisonSet(c: Comparison, activeCount: number): string {
  return c.basis === COMPARISON.active
    ? `${String(c.n)} aktiven Angeboten dieser Suche`
    : `${String(c.n)} Angeboten der letzten 12 Monate (${String(activeCount)} aktiv, ${String(Math.max(0, c.n - activeCount))} beendet), weil weniger als 5 aktiv sind`;
}
