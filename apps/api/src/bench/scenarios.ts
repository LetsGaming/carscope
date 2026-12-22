import { COLLECTOR_SHAPE } from "./corpus.ts";
import type { DerivedPage } from "./derived.ts";
import type { Label, Truth } from "./metrics.ts";
import { advertKey } from "./replay.ts";
import { adapterForUrl } from "./universe.ts";
import type { RawListing } from "@carscope/core";

/**
 * A later collection run built from a recorded one by a known change, so what
 * the store should conclude is known exactly rather than labelled by hand.
 */
export interface Scenario {
  readonly id: string;
  readonly about: string;
  /** The pages of each run after the recorded one, in order. */
  readonly later: readonly (readonly DerivedPage[])[];
  readonly truth: Truth;
}

const EVERY_REMOVED = 5;
const EVERY_REPRICED = 7;
const EVERY_REPOSTED = 9;
const REPRICE_FACTOR = 0.95;
const REPOST_FACTOR = 0.97;
const REPOST_EXTRA_KM = 200;
const SERVER_ERROR = 500;

const keyOf = (page: DerivedPage, listing: RawListing): string =>
  advertKey(adapterForUrl(page.url)?.id ?? "", listing.sourceListingId);

/** Changes the adverts of the collector's own pages; pages that were not read stay as they are. */
function mapListings(
  pages: readonly DerivedPage[],
  change: (listing: RawListing, key: string) => RawListing | null,
): DerivedPage[] {
  return pages.map((page) => {
    if (page.shape !== COLLECTOR_SHAPE || page.page === null) return page;
    const listings = page.page.listings.flatMap((l) => {
      const next = change(l, keyOf(page, l));
      return next === null ? [] : [next];
    });
    return { ...page, page: { ...page.page, listings } };
  });
}

/** Every n-th labelled advert that the collector's own pages show, in a fixed order. */
function pick(pages: readonly DerivedPage[], truth: Truth, every: number, only?: string): Set<string> {
  const shown = new Set<string>();
  for (const page of pages) {
    if (page.shape !== COLLECTOR_SHAPE || page.page === null) continue;
    for (const l of page.page.listings) shown.add(keyOf(page, l));
  }
  const keys = [...shown]
    .filter((key) => truth.has(key) && (only === undefined || key.startsWith(`${only}:`)))
    .sort();
  return new Set(keys.filter((_, i) => i % every === 0));
}

export function scenarios(pages: readonly DerivedPage[], truth: Truth): Scenario[] {
  const relabel = (change: (key: string, label: Label) => Label): Map<string, Label> =>
    new Map([...truth].map(([key, label]) => [key, change(key, label)] as const));

  const removed = pick(pages, truth, EVERY_REMOVED);
  const repriced = pick(pages, truth, EVERY_REPRICED);
  const reposted = pick(pages, truth, EVERY_REPOSTED, "kleinanzeigen");
  const renamed = (id: string): string => `${id}9`;

  const repostTruth = relabel((key, label) => (reposted.has(key) ? { ...label, live: false } : label));
  for (const key of reposted) {
    const label = truth.get(key);
    const [source = "", id = ""] = key.split(":");
    if (label !== undefined) repostTruth.set(advertKey(source, renamed(id)), label);
  }

  const lastPagePerHost = new Map<string, string>();
  for (const page of pages) {
    if (page.shape === COLLECTOR_SHAPE && page.page !== null) lastPagePerHost.set(new URL(page.url).host, page.url);
  }
  const lastPages = new Set(lastPagePerHost.values());

  return [
    { id: "unchanged", about: "the same pages one day later", later: [pages], truth },
    {
      id: "removed", about: "every fifth advert is gone",
      later: [mapListings(pages, (l, key) => (removed.has(key) ? null : l))],
      truth: relabel((key, label) => (removed.has(key) ? { ...label, live: false } : label)),
    },
    {
      id: "repriced", about: "every seventh advert is 5 % cheaper",
      later: [mapListings(pages, (l, key) => (repriced.has(key) ? { ...l, price: Math.round(l.price * REPRICE_FACTOR) } : l))],
      truth,
    },
    {
      id: "reposted", about: "every ninth Kleinanzeigen advert is posted again, cheaper and with more kilometres",
      later: [mapListings(pages, (l, key) => (!reposted.has(key) ? l : {
        ...l,
        sourceListingId: renamed(l.sourceListingId),
        url: `${l.url}9`,
        price: Math.round(l.price * REPOST_FACTOR),
        attributes: {
          ...l.attributes,
          ...(l.attributes.mileageKm === undefined || l.attributes.mileageKm === null
            ? {} : { mileageKm: l.attributes.mileageKm + REPOST_EXTRA_KM }),
        },
      }))],
      truth: repostTruth,
    },
    {
      id: "cut-short", about: "the last page of each portal fails on the second run",
      later: [pages.map((page) => (lastPages.has(page.url)
        ? { ...page, status: SERVER_ERROR, page: null, reason: "server error" } : page))],
      truth,
    },
  ];
}
