import { BASE_CURRENCY, DAY_MS, MINUTE_MS, wattToKw, wattToPs } from "@carscope/core";

export { wattToKw, wattToPs };

const LOCALE = "de-DE";

const EUR = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: BASE_CURRENCY,
  maximumFractionDigits: 0,
});
const NUM = new Intl.NumberFormat(LOCALE);
const PCT = new Intl.NumberFormat(LOCALE, { style: "percent", maximumFractionDigits: 1 });

export const eur = (v: number): string => EUR.format(Math.round(v));
export const num = (v: number): string => NUM.format(Math.round(v));
export const pct = (v: number): string => (v > 0 ? "+" : "") + PCT.format(v);

const DATE = new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit", year: "numeric" });
export const date = (iso: string): string => DATE.format(new Date(iso));

const STAMP = new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** "23.12., 22:40": day and time without the year, for something recent. */
export const stamp = (iso: string): string => STAMP.format(new Date(iso));

/** "2026-03" as "03/26". */
export function monthLabel(month: string): string {
  const [year, number] = month.split("-");
  return `${number ?? ""}/${year?.slice(2) ?? ""}`;
}

const MINUTES_PER_HOUR = 60;

export function registration(iso: string | null): string {
  if (!iso) return "–";
  const [year, month] = iso.split("-");
  return month ? `${month}/${year?.slice(2) ?? ""}` : (year ?? "–");
}

export function relativeTime(iso: string | null): string {
  if (!iso) return "nie";
  const elapsed = Date.now() - Date.parse(iso);
  const minutes = Math.round(elapsed / MINUTE_MS);
  if (minutes < MINUTES_PER_HOUR) return `vor ${minutes} Min.`;
  if (elapsed < DAY_MS) return `vor ${Math.round(minutes / MINUTES_PER_HOUR)} Std.`;
  const days = Math.round(elapsed / DAY_MS);
  return `vor ${days} ${days === 1 ? "Tag" : "Tagen"}`;
}

/**
 * A listing states where the car is; the obvious next question is how far that
 * is. OpenStreetMap needs no key and no account.
 */
export function mapsUrl(place: {
  postalCode: string | null;
  city: string | null;
  market: string;
}): string | null {
  if (!place.postalCode && !place.city) return null;
  const query = [place.postalCode, place.city, place.market].filter(Boolean).join(" ");
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(query)}`;
}
