interface Priced {
  readonly observedAt: string;
  readonly baseAmount: number;
}

/**
 * When the price last moved to what it is now: the first time it was seen after
 * the last different amount. Null where no other amount was ever seen.
 */
export function lastChangeAt(history: readonly Priced[], price: number): string | null {
  const byTime = [...history].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const other = byTime.map((p) => p.baseAmount !== price).lastIndexOf(true);
  if (other === -1) return null;
  return byTime.slice(other + 1).find((p) => p.baseAmount === price)?.observedAt ?? null;
}
