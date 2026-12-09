import { ref, watch, type Ref } from "vue";
import { HOUR_MS } from "@carscope/core";

/** `since` is the visit before this one: what changed after it is marked. */
export interface Visit {
  visitAt: string;
  since: string | null;
}

export type ChangeMark = "Neu" | "Preis geändert";

/** A return sooner than this continues the same visit, so a reload keeps the marks. */
const SAME_VISIT_MS = 6 * HOUR_MS;
const KEY_PREFIX = "carscope.visit.";

export function nextVisit(stored: Visit | null, now: Date): Visit {
  if (stored === null) return { visitAt: now.toISOString(), since: null };
  if (now.getTime() - Date.parse(stored.visitAt) < SAME_VISIT_MS) return stored;
  return { visitAt: now.toISOString(), since: stored.visitAt };
}

const isTime = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));

export function readVisit(raw: string | null): Visit | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || !("visitAt" in value) || !("since" in value)) return null;
  const { visitAt, since } = value;
  if (!isTime(visitAt) || (since !== null && !isTime(since))) return null;
  return { visitAt, since };
}

interface Dated {
  readonly firstSeenAt: string;
  readonly priceChangedAt: string | null;
}

export function changeMark(car: Dated, since: string | null): ChangeMark | null {
  if (since === null) return null;
  if (car.firstSeenAt > since) return "Neu";
  return car.priceChangedAt !== null && car.priceChangedAt > since ? "Preis geändert" : null;
}

/** The line above the list, such as "2 neu, 1 Preis geändert"; null when there is nothing to say. */
export function changeSummary(cars: readonly Dated[], since: string | null): string | null {
  const marks = cars.map((car) => changeMark(car, since));
  const added = marks.filter((mark) => mark === "Neu").length;
  const priced = marks.filter((mark) => mark === "Preis geändert").length;
  const parts = [
    added > 0 ? `${String(added)} neu` : null,
    priced > 0 ? `${String(priced)} ${priced === 1 ? "Preis" : "Preise"} geändert` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(", ") : null;
}

const RANK: Readonly<Record<ChangeMark, number>> = { "Neu": 0, "Preis geändert": 1 };
const rank = (mark: ChangeMark | null): number => (mark === null ? 2 : RANK[mark]);

/** New cars first, then changed prices, then the rest. */
export const byChange = (since: string | null) => (a: Dated, b: Dated): number =>
  rank(changeMark(a, since)) - rank(changeMark(b, since));

/** Records a visit to a saved search and returns the time to compare its results with. */
export function useLastVisit(searchId: Ref<string | null>): Ref<string | null> {
  const since = ref<string | null>(null);
  watch(searchId, (id) => {
    since.value = null;
    if (id === null) return;
    // A browser that refuses storage shows no marks.
    try {
      const visit = nextVisit(readVisit(localStorage.getItem(KEY_PREFIX + id)), new Date());
      localStorage.setItem(KEY_PREFIX + id, JSON.stringify(visit));
      since.value = visit.since;
    } catch {
      since.value = null;
    }
  }, { immediate: true });
  return since;
}
