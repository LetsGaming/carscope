import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  toBodyStyle, toCurrency, toFuel, toGearbox, toMarket, toSellerType,
  type ListPage, type RawListing,
} from "@carscope/core";
import { asNumber, asString, isRecord } from "@carscope/collector";

/**
 * One captured page after its parser ran. The raw pages stay out of the
 * repository, so this is what a machine without them replays: everything behind
 * the parsers is exercised, the parsers themselves are not.
 */
export interface DerivedPage {
  readonly shape: string;
  readonly url: string;
  readonly status: number;
  /** Null when the page could not be read; `reason` says why. */
  readonly page: ListPage | null;
  readonly reason: string | null;
}

const has = (o: Record<string, unknown>, key: string): boolean => o[key] !== undefined;
const flag = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);

function readAttributes(o: Record<string, unknown>): RawListing["attributes"] {
  const make = asString(o["make"]);
  const model = asString(o["model"]);
  const market = toMarket(asString(o["market"]));
  return {
    ...(make === null ? {} : { make }),
    ...(model === null ? {} : { model }),
    ...(market === null ? {} : { market }),
    ...(has(o, "variant") ? { variant: asString(o["variant"]) } : {}),
    ...(has(o, "bodyStyle") ? { bodyStyle: toBodyStyle(asString(o["bodyStyle"])) } : {}),
    ...(has(o, "firstRegistration") ? { firstRegistration: asString(o["firstRegistration"]) } : {}),
    ...(has(o, "mileageKm") ? { mileageKm: asNumber(o["mileageKm"]) } : {}),
    ...(has(o, "powerW") ? { powerW: asNumber(o["powerW"]) } : {}),
    ...(has(o, "fuel") ? { fuel: toFuel(asString(o["fuel"])) } : {}),
    ...(has(o, "gearbox") ? { gearbox: toGearbox(asString(o["gearbox"])) } : {}),
    ...(has(o, "sellerType") ? { sellerType: toSellerType(asString(o["sellerType"])) } : {}),
    ...(has(o, "sellerName") ? { sellerName: asString(o["sellerName"]) } : {}),
    ...(has(o, "postalCode") ? { postalCode: asString(o["postalCode"]) } : {}),
    ...(has(o, "city") ? { city: asString(o["city"]) } : {}),
    ...(has(o, "damaged") ? { damaged: flag(o["damaged"]) } : {}),
    ...(has(o, "firstListedAt") ? { firstListedAt: asString(o["firstListedAt"]) } : {}),
    ...(has(o, "description") ? { description: asString(o["description"]) } : {}),
  };
}

function readListing(entry: unknown): RawListing[] {
  if (!isRecord(entry)) return [];
  const sourceListingId = asString(entry["sourceListingId"]);
  const url = asString(entry["url"]);
  // An empty title is a title: asString reads it as missing.
  const title = typeof entry["title"] === "string" ? entry["title"] : null;
  const price = asNumber(entry["price"]);
  const currency = toCurrency(asString(entry["currency"]));
  const photos = entry["photoUrls"];
  const attributes = entry["attributes"];
  if (sourceListingId === null || url === null || title === null || price === null || currency === null) return [];
  return [{
    sourceListingId, url, title, price, currency,
    photoUrls: Array.isArray(photos) ? photos.flatMap((p: unknown) => (typeof p === "string" ? [p] : [])) : [],
    attributes: isRecord(attributes) ? readAttributes(attributes) : {},
  }];
}

function readPage(entry: unknown): DerivedPage[] {
  if (!isRecord(entry)) return [];
  const shape = asString(entry["shape"]);
  const url = asString(entry["url"]);
  const status = asNumber(entry["status"]);
  if (shape === null || url === null || status === null) return [];
  const raw = entry["page"];
  const listings = isRecord(raw) ? raw["listings"] : null;
  const note = isRecord(raw) ? asString(raw["note"]) : null;
  const page: ListPage | null = !isRecord(raw) || !Array.isArray(listings) ? null : {
    listings: listings.flatMap(readListing),
    hasMore: raw["hasMore"] === true,
    ...(note === null ? {} : { note }),
    ...(asNumber(raw["total"]) === null ? {} : { total: asNumber(raw["total"]) ?? 0 }),
  };
  return [{ shape, url, status, page, reason: asString(entry["reason"]) }];
}

export interface DerivedCorpus {
  /** When the pages were recorded. */
  readonly at: string;
  readonly pages: readonly DerivedPage[];
}

/** Compressed: the adverts of a common model are several megabytes of photo addresses. */
export const DERIVED_FILE = "pages.json.gz";

export function writeDerived(path: string, corpus: DerivedCorpus): void {
  writeFileSync(path, gzipSync(JSON.stringify(corpus)));
}

export function readDerived(path: string): DerivedCorpus | null {
  if (!existsSync(path)) return null;
  const parsed: unknown = JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
  if (!isRecord(parsed)) return null;
  const at = asString(parsed["at"]);
  const pages = parsed["pages"];
  return at === null || !Array.isArray(pages) ? null : { at, pages: pages.flatMap(readPage) };
}
