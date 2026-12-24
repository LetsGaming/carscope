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

/** Calendar days between the two times, as the reader counts them. */
function daysBetween(from: number, to: number): number {
  const midnight = (time: number): number => new Date(time).setHours(0, 0, 0, 0);
  return Math.round((midnight(to) - midnight(from)) / DAY_MS);
}

/** A date from two days on: a count of days would disagree with the elapsed time in the source list. */
function sinceDay(then: number, now: number): string {
  const days = daysBetween(then, now);
  if (days <= 0) return "seit heute";
  return days === 1 ? "seit gestern" : `seit ${DAY_AND_MONTH.format(then)}`;
}

const DAY_AND_MONTH = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit" });

/**
 * The portals whose stored adverts may be out of date; null when there are none.
 * Their cars stay in the figures, so the line says "no new data", not "without".
 */
export function staleNotice(
  sources: readonly (Parameters<typeof sourceState>[0] & { label: string })[],
  now = Date.now(),
): string | null {
  const old = sources.filter((s) => ["failed", "stale"].includes(sourceState(s, now)));
  const dated = old.flatMap((s) =>
    s.lastOkAt === null ? [] : [`${s.label} ${sinceDay(Date.parse(s.lastOkAt), now)}`]);
  const never = old.filter((s) => s.lastOkAt === null).map((s) => s.label);
  const parts = [
    dated.length === 0 ? null : `ohne neue Daten von ${dated.join(", ")}`,
    never.length === 0 ? null : `ohne Daten von ${never.join(", ")}`,
  ].filter((part) => part !== null);
  // It stands as a line of its own, so it starts like one.
  const text = parts.join("; ");
  return text === "" ? null : text.charAt(0).toUpperCase() + text.slice(1);
}
