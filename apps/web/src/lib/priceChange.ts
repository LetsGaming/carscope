interface Priced {
  readonly observedAt: string;
  readonly baseAmount: number;
  readonly sourceId: string;
}

/**
 * When the car's price last moved. The car costs what its cheapest portal asks,
 * so a second portal that follows a day later is not a second change.
 * Null where the price never moved.
 */
export function lastChangeAt(history: readonly Priced[]): string | null {
  const latest = new Map<string, number>();
  let low: number | null = null;
  let at: string | null = null;
  for (const p of [...history].sort((a, b) => a.observedAt.localeCompare(b.observedAt))) {
    latest.set(p.sourceId, p.baseAmount);
    const now = Math.min(...latest.values());
    if (low !== null && now !== low) at = p.observedAt;
    low = now;
  }
  return at;
}
