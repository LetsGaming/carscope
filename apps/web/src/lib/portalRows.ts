import type { VehicleListing } from "./types.ts";

export interface PortalRow {
  readonly sourceId: string;
  readonly price: number | null;
  readonly firstSeenAt: string;
  /** Null while the portal still lists the car. */
  readonly endedAt: string | null;
  /** Adverts that are still up come first. */
  readonly urls: readonly string[];
  /** What each of those adverts calls itself, which tells two adverts of one portal apart. */
  readonly titles: readonly string[];
}

const later = (a: string, b: string): string => (a > b ? a : b);

/**
 * One row per portal, because a price is known per portal and not per advert.
 * The order is that of the server's price rule, so the first row holds the
 * price of the car.
 */
export function portalRows(listings: readonly VehicleListing[]): PortalRow[] {
  const portals = new Map<string, VehicleListing[]>();
  for (const l of listings) portals.set(l.sourceId, [...(portals.get(l.sourceId) ?? []), l]);

  return [...portals].map(([sourceId, adverts]) => {
    const live = adverts.filter((a) => a.delistedAt === null);
    const ordered = [...live, ...adverts.filter((a) => a.delistedAt !== null)];
    return {
      sourceId,
      price: adverts[0]?.price ?? null,
      firstSeenAt: adverts.map((a) => a.firstSeenAt).reduce((a, b) => (a < b ? a : b)),
      endedAt: live.length > 0 ? null : adverts.map((a) => a.delistedAt ?? "").reduce(later),
      urls: ordered.map((a) => a.url),
      titles: ordered.map((a) => a.title),
    };
  }).sort((a, b) =>
    Number(a.endedAt !== null) - Number(b.endedAt !== null)
    || (a.price ?? Infinity) - (b.price ?? Infinity)
    || a.sourceId.localeCompare(b.sourceId));
}
