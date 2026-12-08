import { COMPARISON, type Comparison } from "@carscope/core";

export interface PriceScale {
  readonly from: number;
  readonly to: number;
}

/** Beyond this many middle halves from the middle half, a price is an outlier. */
const FENCE = 1.5;
const PAD = 0.04;

/**
 * One scale for every row of a list, so positions compare down the column. A
 * single car at five times the median would squeeze all the others into one
 * spot, so the scale stops at the outlier fences and the row says so.
 */
export function priceScale(c: Comparison): PriceScale | null {
  if (c.basis === COMPARISON.none) return null;
  const spread = Math.max(c.p75 - c.p25, c.p50 * 0.1);
  const from = Math.max(c.min, c.p25 - FENCE * spread);
  const to = Math.min(c.max, c.p75 + FENCE * spread);
  const pad = Math.max((to - from) * PAD, 1);
  return { from: from - pad, to: to + pad };
}

export function position(scale: PriceScale, price: number): { percent: number; outside: "below" | "above" | null } {
  const raw = ((price - scale.from) / (scale.to - scale.from)) * 100;
  return {
    percent: Math.min(100, Math.max(0, raw)),
    outside: raw < 0 ? "below" : raw > 100 ? "above" : null,
  };
}
