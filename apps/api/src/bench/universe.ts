import { ALL_ADAPTERS, slug } from "@carscope/collector";
import { normaliseName, type RawListing, type SourceAdapter } from "@carscope/core";
import { NO_ANSWER, readCapture, type Manifest } from "./corpus.ts";
import type { DerivedPage } from "./derived.ts";
import { advertKey } from "./replay.ts";

/** One advert as any captured page showed it: what a person labels, and what the true statistics are built from. */
export interface UniverseAdvert {
  readonly key: string;
  readonly sourceId: string;
  /** Every query shape whose pages showed it. */
  readonly shapes: readonly string[];
  readonly listing: RawListing;
}

const HOSTS: readonly (readonly [string, string])[] = [
  ["kleinanzeigen.", "kleinanzeigen"], ["autoscout24.", "autoscout24"],
  ["autouncle.", "autouncle"], ["mobile.de", "mobile.de"],
];

export function adapterForUrl(url: string): SourceAdapter | null {
  const host = new URL(url).host;
  const id = HOSTS.find(([part]) => host.includes(part))?.[1];
  return ALL_ADAPTERS.find((a) => a.id === id) ?? null;
}

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
/** Digits with the separators people put into a phone number, with or without a country or area prefix. */
const DIGIT_RUN = /(?<!\d)(?:\+|00?)?\(?\d[\d\s/().-]{6,}\d/g;
/** The same, but only when it starts like a phone number. Used where the text is compared between adverts. */
const DIALLED_RUN = /(?<!\d)(?:\+|0\s?|(?:49|43|31)\s?|(?=1[5-7]\d))\d[\d\s/().-]{6,}\d/g;
/** A run that does not open with + or 0 needs one digit more before it is read as a number to call. */
const UNPREFIXED_MIN_DIGITS = 10;
const PHONE_MIN_DIGITS = 9;
/**
 * A mileage or a price with its thousands dot (no leading zero, at most two
 * groups), and an inspection or registration date with a real month.
 */
const CAR_FIGURE = /(?<![\d.])[1-9]\d{0,2}(?:\.\d{3}){1,2}(?![\d.])|(?<![\d/])(?:0[1-9]|1[0-2])\/\d{2}(?:\d{2})?(?![\d/])/g;
/** Text that ends in the start of a dialled number: what follows belongs to it, whatever it looks like. */
const DIALLING = /(?:\+|(?<!\d)0)\d[\d\s/().-]*$/;
const UUID_AT_END = /-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=[/?#]|$)/i;
/** Kleinanzeigen repeats the advert title in the address. */
const TITLE_IN_KLEINANZEIGEN_URL = /(\/s-anzeige\/)([^/]+)/;
/** Private-use characters, which no advert contains, mark where a figure was set aside. */
const KEPT_OPEN = String.fromCharCode(0xe000);
const KEPT_CLOSE = String.fromCharCode(0xe001);
const KEPT = new RegExp(`${KEPT_OPEN}(\\d+)${KEPT_CLOSE}`, "g");

/**
 * The car's own figures are set aside first, so a phone number written next to
 * a price or a date is still a run of its own and cannot hide behind them. A
 * figure that continues a dialled number is not set aside.
 */
function withoutNumbers(text: string, run: RegExp): string {
  const kept: string[] = [];
  const mailed = text.replace(EMAIL, "[E-Mail]");
  const guarded = mailed.replace(CAR_FIGURE, (figure, offset: number) => {
    if (DIALLING.test(mailed.slice(0, offset))) return figure;
    kept.push(figure);
    return `${KEPT_OPEN}${String(kept.length - 1)}${KEPT_CLOSE}`;
  });
  return guarded
    .replace(run, (found) => {
      const digits = found.replace(/\D/g, "").length;
      const needed = /^\s*\(?[+0]/.test(found) ? PHONE_MIN_DIGITS : UNPREFIXED_MIN_DIGITS;
      return digits >= needed ? "[Telefon]" : found;
    })
    .replace(KEPT, (_, index: string) => kept[Number(index)] ?? "");
}

/**
 * AutoScout24 puts the advert text into the address in every country, under a
 * different path word in each. The address is rebuilt from the cleared title;
 * one that does not end in the advert id keeps only the id.
 */
function autoScoutAddress(url: string, title: string, sourceListingId: string): string {
  const parsed = new URL(url);
  const id = UUID_AT_END.exec(parsed.pathname)?.[1];
  const lead = parsed.pathname.split("/").filter(Boolean).slice(0, -1).join("/");
  return id === undefined
    ? `${parsed.origin}/${sourceListingId}`
    : `${parsed.origin}/${lead}${lead === "" ? "" : "/"}${slug(title)}-${id}`;
}

function clearedAddress(listing: RawListing, title: string): string {
  let host: string;
  try {
    host = new URL(listing.url).host;
  } catch {
    return "";
  }
  if (host.includes("autoscout24.")) return autoScoutAddress(listing.url, title, listing.sourceListingId);
  return listing.url.replace(TITLE_IN_KLEINANZEIGEN_URL, (_, lead: string) => lead + slug(title));
}

/**
 * Sellers write their phone number and address into the advert. A title or a
 * variant is compared between adverts, so only what starts like a phone number
 * is taken out of it; a wrong hit there would change what the benchmark measures.
 */
export const withoutContacts = (text: string): string => withoutNumbers(text, DIALLED_RUN);

/** Free text is read by no duplicate rule, so every long run of digits goes. */
export const withoutContactsInText = (text: string): string => withoutNumbers(text, DIGIT_RUN);

/**
 * What the repository may hold of an advert. A seller's name is compared, never
 * shown, so a stand-in that compares the same takes its place.
 */
export function withoutPersonalData(listing: RawListing, standIn: (sellerName: string) => string): RawListing {
  const { sellerName, description, variant } = listing.attributes;
  const title = withoutContacts(listing.title);
  return {
    ...listing,
    title,
    // Rebuilt from the cleared title rather than cleaned: a number spelt with hyphens would slip through.
    url: clearedAddress(listing, title),
    attributes: {
      ...listing.attributes,
      ...(variant === undefined || variant === null ? {} : { variant: withoutContacts(variant) }),
      ...(sellerName === undefined || sellerName === null ? {} : {
        sellerName: standIn(sellerName),
      }),
      ...(description === undefined || description === null ? {} : { description: withoutContactsInText(description) }),
    },
  };
}

/**
 * Numbers sellers in the order they appear. A name is compared between adverts
 * and never shown, so a number that compares the same takes its place; unlike a
 * hash it cannot be tried against a list of names.
 */
export function sellerStandIns(): (sellerName: string) => string {
  const known = new Map<string, string>();
  return (sellerName) => {
    const key = normaliseName(sellerName);
    const standIn = known.get(key) ?? `seller ${String(known.size + 1)}`;
    known.set(key, standIn);
    return standIn;
  };
}

/** Runs every captured page through its parser, which is told the model the search names. */
export function derive(dir: string, manifest: Manifest, model: string | null): DerivedPage[] {
  const standIn = sellerStandIns();
  return manifest.captures.map((capture): DerivedPage => {
    const unread = (reason: string): DerivedPage =>
      ({ shape: capture.shape, url: capture.url, status: capture.status, page: null, reason });
    const adapter = adapterForUrl(capture.url);
    const body = readCapture(dir, capture);
    if (adapter === null) return unread("no adapter for this host");
    if (capture.status === NO_ANSWER || body === null) return unread("no answer");
    const parsed = adapter.parseList(body, { url: capture.url, ...(model === null ? {} : { model }) });
    if (!parsed.ok) return unread(parsed.error.message);
    return {
      shape: capture.shape, url: capture.url, status: capture.status, reason: null,
      page: { ...parsed.value, listings: parsed.value.listings.map((l) => withoutPersonalData(l, standIn)) },
    };
  });
}

export function universeOf(pages: readonly DerivedPage[]): UniverseAdvert[] {
  const adverts = new Map<string, UniverseAdvert>();
  for (const page of pages) {
    const adapter = adapterForUrl(page.url);
    if (adapter === null || page.page === null || page.status >= 400) continue;
    for (const listing of page.page.listings) {
      const key = advertKey(adapter.id, listing.sourceListingId);
      const seen = adverts.get(key);
      if (seen === undefined) adverts.set(key, { key, sourceId: adapter.id, shapes: [page.shape], listing });
      else if (!seen.shapes.includes(page.shape)) adverts.set(key, { ...seen, shapes: [...seen.shapes, page.shape] });
    }
  }
  return [...adverts.values()];
}