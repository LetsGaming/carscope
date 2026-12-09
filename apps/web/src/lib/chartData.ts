import { MIN_SAMPLE_FOR_TREND, type Band } from "@carscope/core";
import { eur } from "./format.ts";

export function bandLabel({ from, to }: Band): string {
  if (from === null) return `bis ${eur(to ?? 0)}`;
  return to === null ? `ab ${eur(from)}` : eur(from);
}

/** Why there is no market history to draw; null when there is one. */
export function historyGap(series: readonly { readonly reliable: boolean }[]): string | null {
  if (series.length === 0) return "Ein Preisverlauf fehlt: Für diese Suche ist noch kein Preis erfasst.";
  if (!series.some((point) => point.reliable)) {
    return `Für einen Preisverlauf sind die Daten zu dünn: Kein Monat hat mindestens ${String(MIN_SAMPLE_FOR_TREND)} Fahrzeuge.`;
  }
  return series.length < 2 ? "Ein Preisverlauf ist noch nicht berechenbar: Erst ein Monat ist erfasst." : null;
}

/** A line needs two points of one portal; one price each says nothing about change. */
export function hasPriceLine(points: readonly { readonly sourceId: string }[]): boolean {
  return new Set(points.map((point) => point.sourceId)).size < points.length;
}
