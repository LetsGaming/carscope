import { DAY_MS } from "@carscope/core";

export type SourceState = "off" | "never" | "failed" | "stale" | "empty" | "fresh";

export const STATE_LABELS: Readonly<Record<SourceState, string>> = {
  off: "aus",
  never: "nie abgefragt",
  failed: "gestört",
  stale: "veraltet",
  empty: "ohne Treffer",
  fresh: "aktuell",
};

/** A source without a success for this long no longer counts as current. */
const STALE_AFTER_MS = DAY_MS;

export function sourceState(
  source: { enabled: boolean; finishedAt: string | null; lastOkAt: string | null; fetched: number; consecutiveFailures: number },
  now = Date.now(),
): SourceState {
  if (!source.enabled) return "off";
  if (source.finishedAt === null) return "never";
  if (source.consecutiveFailures > 0) return "failed";
  if (source.lastOkAt === null || now - Date.parse(source.lastOkAt) > STALE_AFTER_MS) return "stale";
  return source.fetched === 0 ? "empty" : "fresh";
}

/** "2 aktuell, 1 gestört": every state that has a source, the off ones left out. */
export function summarise(sources: Parameters<typeof sourceState>[0][], now = Date.now()): string {
  const counts = new Map<SourceState, number>();
  for (const source of sources) {
    const state = sourceState(source, now);
    if (state !== "off") counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  const parts = (["fresh", "empty", "stale", "failed", "never"] as const)
    .filter((state) => counts.has(state))
    .map((state) => `${String(counts.get(state))} ${STATE_LABELS[state]}`);
  return parts.length === 0 ? "keine Quelle aktiv" : parts.join(", ");
}
