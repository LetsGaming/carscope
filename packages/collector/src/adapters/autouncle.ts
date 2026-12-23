import {
  CRITERION, CURRENCY, HOUR_MS, containsName, modelAgrees, modelTerms, ok, err, failure, FAILURE, toMarket,
  type BodyStyle, type Criteria, type ListPage, type Market, type QueryContext,
  type RawListing, type RequestSpec, type Result, type SourceAdapter,
} from "@carscope/core";
import {
  blocksBy, cleanVariant, decodeEntities, germanNumber, powerLabelToWatt, registrationToIso, visibleText,
} from "../text.ts";
import { makeLabel, splitMakeModel, wordsAfterMake } from "./make-model.ts";

const HOST: Readonly<Record<string, string>> = {
  DE: "https://www.autouncle.de/de", AT: "https://www.autouncle.at/de",
  NL: "https://www.autouncle.nl/nl", BE: "https://www.autouncle.be/nl",
  FR: "https://www.autouncle.fr/fr", IT: "https://www.autouncle.it/it",
  ES: "https://www.autouncle.es/es", SE: "https://www.autouncle.se/sv",
  PL: "https://www.autouncle.pl/pl", CH: "https://www.autouncle.ch/de",
};

const PATH: Readonly<Record<string, string>> = {
  DE: "gebrauchtwagen", AT: "gebrauchtwagen", CH: "gebrauchtwagen",
  NL: "occasions", BE: "occasions", FR: "voiture-occasion",
  IT: "auto-usate", ES: "coches-segunda-mano", SE: "begagnade-bilar", PL: "samochody-uzywane",
};

const BODY: Readonly<Record<string, BodyStyle>> = {
  coupe: "coupe", "coupé": "coupe", sedan: "sedan", saloon: "sedan", limousine: "sedan",
  stationwagon: "wagon", wagon: "wagon", estate: "wagon", kombi: "wagon",
  hatchback: "hatchback", kleinwagen: "hatchback", suv: "suv",
  convertible: "convertible", cabriolet: "convertible", cabrio: "convertible",
  van: "van", mpv: "van",
};

const FUEL: Readonly<Record<string, "petrol" | "diesel" | "electric" | "hybrid" | "lpg">> = {
  benzin: "petrol", diesel: "diesel", elektro: "electric", hybrid: "hybrid", autogas: "lpg",
};

/**
 * AutoUncle is a meta-search that already aggregates the portals, including ones
 * that refuse to be read directly, so one request returns mobile.de, AutoScout24
 * and Kleinanzeigen together. That is the whole reason this adapter exists.
 *
 * The result page is a Next.js App Router document. It once carried the listings
 * in the RSC flight payload, but that payload no longer holds them (the cards
 * are only in the rendered DOM now), so this reads the DOM, which is the set of
 * cars actually on the page. Each card is attributed to AutoUncle, the source it
 * was fetched from, not to the portal the advert originated on: a listing's
 * origin is a property of the advert, not the search, and tracking it added a
 * cross-source concept no other adapter shared for no real benefit.
 */
export const autoUncle: SourceAdapter = {
  id: "autouncle",
  label: "AutoUncle",
  markets: Object.keys(HOST) as Market[],
  currency: CURRENCY.eur,
  minIntervalMs: 6 * HOUR_MS,
  unsupported: [CRITERION.text, CRITERION.excludeDamaged, CRITERION.area],
  needsBrowser: true,

  buildQuery(c: Criteria, page: number, { market }: QueryContext): RequestSpec {
    const { make, model } = splitMakeModel(c);
    if (make === null) {
      return { url: HOST[market] ?? HOST["DE"] ?? "", skip: 'keine Marke erkannt: Marke voranstellen, z. B. "VW Golf"' };
    }

    const host = HOST[market] ?? HOST["DE"] as string;
    const segment = PATH[market] ?? PATH["DE"] as string;
    // The make goes into the address as it was typed. "VW/Golf" is a page of the site (the German
    // one may hold no offers); "Volkswagen/Golf" is not, and returns the list of models instead.
    const path = [host, segment, capitalise(make), model === null ? null : capitalise(model)]
      .filter(Boolean).join("/");

    const q = new URLSearchParams();
    const set = (key: string, value: number | null): void => {
      if (value !== null) q.set(`s[${key}]`, String(value));
    };
    set("min_year", c.registrationYear.min);
    set("max_year", c.registrationYear.max);
    set("min_hp", c.powerPs.min);
    set("max_hp", c.powerPs.max);
    set("min_price", c.priceEur.min);
    set("max_price", c.priceEur.max);
    set("max_km", c.mileageKm.max);
    set("min_km", c.mileageKm.min);
    if (page > 1) q.set("page", String(page));

    return { url: q.size === 0 ? path : `${path}?${q.toString()}` };
  },

  parseList(body: string, spec: RequestSpec): Result<ListPage> {
    const listings = domListings(body, spec.url);
    if (listings.length === 0) {
      return err(failure(FAILURE.parse, "AutoUncle lieferte keine auswertbaren Inserate"));
    }

    // One page is requested and it holds the whole result set for the searches
    // this runs: a specific model in one market. Asking for a second page would
    // fetch an empty one, and an empty page reads as a parse failure that marks
    // the whole market degraded, so pagination is deliberately not followed.
    // The heading states how many offers there are. A page that shows fewer has not shown them all,
    // and a read that stops there must not be taken for the whole portal.
    // From the second page on the heading counts pages ("Seite 2 von 177"), not offers.
    const paged = pagesStated(body);
    if (paged !== null) return ok({ listings, hasMore: paged.page < paged.pages });
    const stated = offersStated(body);
    return ok({
      listings, hasMore: stated !== null && stated > listings.length * pageOf(spec.url),
      ...(stated === null ? {} : { total: stated }),
    });
  },

  /**
   * The card only ever names one photo, so the rest of the gallery is a real
   * gap the card's own URL cannot fill by resizing, unlike the one photo it
   * does carry, see `fullSizeImage` below. There is no free-text description
   * here: AutoUncle never hosts the advert's own text, only a link to the
   * portal it was read from.
   */
  parseDetail(body: string): Result<Partial<RawListing>> {
    const photoUrls = detailPhotos(body);
    const facts = detailFacts(body);
    const motor = facts.get("Motor") ?? "";
    const fuel = FUEL[(/Benzin|Diesel|Elektro|Hybrid|Autogas/i.exec(motor)?.[0] ?? "").toLowerCase()];
    const gearbox = facts.get("Getriebe");
    const mileage = germanNumber(facts.get("Km") ?? null);
    const power = powerLabelToWatt(/\d[\d.]*\s*PS/.exec(motor)?.[0] ?? motor);
    const registration = monthYear(facts.get("Erstzulassung") ?? null);
    const bodyStyle = BODY[(facts.get("Ausstattungslinie") ?? "").toLowerCase()];
    return ok({
      ...(photoUrls.length > 0 ? { photoUrls } : {}),
      attributes: {
        ...(mileage === null ? {} : { mileageKm: mileage }),
        ...(registration === null ? {} : { firstRegistration: registration }),
        ...(power === null ? {} : { powerW: power }),
        ...(fuel === undefined ? {} : { fuel }),
        ...(bodyStyle === undefined ? {} : { bodyStyle }),
        ...(gearbox === undefined ? {} : /Automatik/i.test(gearbox) ? { gearbox: "automatic" as const }
          : /Schalt|Manuell/i.test(gearbox) ? { gearbox: "manual" as const } : {}),
      },
    });
  },
};

/**
 * The card's image is `medium_{asset}.webp`; the same asset without that
 * prefix is the full-resolution photo the detail page renders, a filename
 * substitution on data the card already carries, not a second request.
 */
function fullSizeImage(url: string): string {
  return url.replace(/\/medium_/, "/");
}

/**
 * "Technische Daten": `<li><span>Km</span><span>86.933</span></li>`. The class
 * names are hashed and change, so only the shape is read. A card shows these
 * only partly, and some not at all, so the page is where a bare card is filled.
 */
function detailFacts(body: string): Map<string, string> {
  const facts = new Map<string, string>();
  const item = /<li[^>]*><span[^>]*>([^<]{2,30})<\/span><span[^>]*>([\s\S]*?)<\/span><\/li>/g;
  for (const m of body.matchAll(item)) {
    const label = decodeEntities(m[1] ?? "").trim();
    const value = visibleText(m[2] ?? "");
    if (label !== "" && value !== "" && value !== "-" && !facts.has(label)) facts.set(label, value);
  }
  return facts;
}

const CARD_LINK = /href="(\/[a-z]{2}(?:-[a-z]{2})?\/d\/(\d+)[^"]*)"/;
/** A spec is the text of a list item, bare or inside the span that follows its icon. */
const SPEC_ITEM = /<li[^>]*>(?:(?:(?!<\/li>)[\s\S])*?<span[^>]*>)?([^<]{2,40})(?:<\/span>\s*)?<\/li>/g;
/** The title is the heading's text, bare or inside the link to the detail page. */
const TITLE = /<h3[^>]*>\s*(?:<a[^>]*>)?([^<]+)/;
/** The subtitle sits directly after the title; keying off that order avoids the hashed class name. */
const VARIANT = /<\/h3>\s*<p[^>]*>([^<]*)<\/p>/;
const IMAGE = /<img[^>]+src="(https:\/\/images\.autouncle\.com\/[^"]+)"/;
const ALT = /<img[^>]+alt="([^"]*)"/;
const PRICE_BLOCK = /<\/h3>\s*(?:<p[^>]*>[^<]*<\/p>)?\s*<\/div>\s*<p[^>]*>([^<]*)</;
/** "60.000 €" in Germany, Italy and Spain, "€ 35.000" in Austria. */
const PRICE_EUR = /(?:(\d[\d.]*)\s*€|€\s*(\d[\d.]*))/;
/**
 * "PLZ Stadt, Region" or "PLZ, Region": the city sits between the postal code
 * and the comma, and is absent when the code is followed straight by it (a
 * listing that states only its federal state). Matched on the element so the
 * city cannot absorb whatever text follows the card.
 */
const PLACE = />\s*(\d{4,5})(?:\s+([^,<]{2,40}?))?,\s*[A-Za-zÄÖÜäöü][^<]*</;
const LAYTIME = /Tage inseriert\s+(\d+)/;
/** Power stands in the photo's description and in the title, in the horsepower word of the country. */
const POWER = /(\d{2,4})\s*(?:PS|CV|KM|pk|hk|ch)\b/;
const AUTOMATIC = /Automati|Automaat|Automática|Automatyczna/i;
const MANUAL = /Schaltgetriebe|Manuell|Manual|Handgeschakeld/i;
const FUEL_WORD = /Benzin|Benzina|Gasolina|Benzyna|Diesel|Diésel|Elektro|Elettric|Eléctric|Hybrid|Ibrid|Híbrid|Autogas|GPL/i;
const BODY_WORD = /Limousine|Coup[eé]|Kombi|SUV|Cabrio|Kleinwagen|Van\b/i;

/**
 * The cards as the browser renders them, which is the set actually on the page.
 * The make is the one the page was asked for. The model is read from the card's
 * own title, because the page of a model family ("BMW 330") holds every member
 * of it, and it has to agree with the model that was asked for: the strip of
 * featured cars advertises other models.
 */
export function domListings(html: string, searchUrl: string): RawListing[] {
  const origin = originOf(searchUrl);
  const asked = searchMakeModel(searchUrl);
  const make = asked.make === null ? null : makeLabel(asked.make);
  const market = marketFromUrl(searchUrl);
  const terms = asked.model === null ? [] : modelTerms(asked.model);

  const found: RawListing[] = [];
  for (const article of blocksBy(html, /<article\b/g)) {
    const link = CARD_LINK.exec(article);
    if (link === null) continue;

    const flat = visibleText(article);
    const title = decodeEntities(TITLE.exec(article)?.[1] ?? "").trim();
    const alt = decodeEntities(ALT.exec(article)?.[1] ?? "");
    const variant = cleanVariant(decodeEntities(VARIANT.exec(article)?.[1] ?? "")) ?? "";

    // A card that names neither the make it was asked for nor the model is another car.
    const named = cardModel(title, make);
    const model = named ?? asked.model;
    if (terms.length > 0 && !(named !== null && modelAgrees(named, terms))
      && !terms.some((term) => containsName(`${title} ${alt}`, term))) continue;

    const specs = [...article.matchAll(SPEC_ITEM)].map((m) => decodeEntities(m[1] ?? "").trim());
    const find = (test: RegExp): string | null => specs.find((v) => test.test(v)) ?? null;

    // A price in another currency is stored as 0, which holds the car: no exchange rate is loaded,
    // and an amount in francs or zloty read as euros would be a wrong price rather than no price.
    // The price stands in the paragraph right after the title block. Elsewhere on a card a euro
    // amount can be a price change or a saving.
    const priceText = decodeEntities(PRICE_BLOCK.exec(article)?.[1] ?? "");
    const euros = PRICE_EUR.exec(priceText) ?? (priceText === "" ? PRICE_EUR.exec(flat) : null);
    const price = germanNumber(euros?.[1] ?? euros?.[2]) ?? 0;

    const image = IMAGE.exec(article)?.[1];
    const place = PLACE.exec(article);
    const laytime = LAYTIME.exec(flat)?.[1];
    const mileage = find(/\bkm\b/);
    const registered = find(/(?:19|20)\d{2}/);
    const fuel = FUEL_WORD.exec(specs.join(" "))?.[0].toLowerCase() ?? "";
    const power = POWER.exec(`${alt} ${title}`)?.[1];

    found.push({
      sourceListingId: link[2] ?? "",
      url: origin + (link[1] ?? ""),
      title,
      price,
      currency: CURRENCY.eur,
      photoUrls: image === undefined ? [] : [fullSizeImage(image)],
      attributes: {
        ...(make === null ? {} : { make }),
        ...(model === null ? {} : { model }),
        ...(variant === "" ? {} : { variant }),
        mileageKm: mileage === null ? null : digits(mileage),
        powerW: powerLabelToWatt(find(/\b(PS|kW)\b/)) ?? powerLabelToWatt(power === undefined ? null : `${power} PS`),
        firstRegistration: monthYear(registered) ?? (/(?:19|20)\d{2}/.exec(registered ?? "")?.[0] ?? null),
        gearbox: find(AUTOMATIC) !== null ? "automatic" : find(MANUAL) !== null ? "manual" : null,
        bodyStyle: BODY[(BODY_WORD.exec(`${specs.join(" ")} ${alt}`)?.[0] ?? "").toLowerCase()] ?? null,
        fuel: FUEL[FUEL_KEY.find(([word]) => fuel.startsWith(word))?.[1] ?? fuel] ?? null,
        postalCode: place?.[1] ?? null,
        city: place?.[2]?.trim().replace(/\s+/g, " ") ?? null,
        firstListedAt: daysAgo(laytime === undefined ? null : Number.parseInt(laytime, 10)),
        ...(market === null ? {} : { market }),
      },
    });
  }
  return found;
}

/** "99.000 km", "102 000 km" and "123'000 km" are one number. */
function digits(text: string): number | null {
  const only = text.replace(/\D/g, "");
  return only === "" ? null : Number.parseInt(only, 10);
}

/** The fuel words of the other countries, by how they begin, as the German word the table knows. */
const FUEL_KEY: readonly (readonly [string, string])[] = [
  ["benzin", "benzin"], ["gasolina", "benzin"], ["benzyna", "benzin"], ["diésel", "diesel"],
  ["elettric", "elektro"], ["eléctric", "elektro"], ["ibrid", "hybrid"], ["híbrid", "hybrid"], ["gpl", "autogas"],
];

/**
 * The model as the card's title names it, right after the make: "Honda S 2000 S
 * 241 PS" is an S 2000, "BMW 330 M Sport" a 330. Null when the title does not
 * open with the make.
 */
function cardModel(title: string, make: string | null): string | null {
  const after = make === null ? null : wordsAfterMake(title, make);
  const first = after?.[0];
  if (first === undefined) return null;
  const next = after?.[1];
  const isBareCode = first.length <= 2 && !/\d/.test(first);
  return isBareCode && next !== undefined && /^\d+$/.test(next) ? `${first} ${next}` : first;
}

/**
 * "Similar cars" further down the same page are other people's listings,
 * hosted on the same image domain with the same path shape, so a plain host
 * match would mix a stranger's car into this one's gallery. Cutting the
 * document at the sponsored-offers section, and dropping the thumbnail row's
 * `small_`-prefixed duplicates of the same images, leaves only this car's own
 * full-size photos.
 */
const GALLERY_IMAGE = /https:\/\/images\.autouncle\.com\/[^"]+\.webp/g;
const SPONSORED_MARKER = 'class="_j4UAK"';

function detailPhotos(html: string): string[] {
  const cut = html.indexOf(SPONSORED_MARKER);
  const region = cut === -1 ? html : html.slice(0, cut);
  const urls = [...region.matchAll(GALLERY_IMAGE)]
    .map((m) => m[0])
    .filter((url) => !url.includes("/small_"));
  return [...new Set(urls)];
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

/**
 * `buildQuery` builds `/{locale}/{listing-segment}/{Make}[/{Model}]`, so the
 * make and model are the third and fourth path segments. Reading them back is
 * exact, where parsing them out of a card's free-text title would not be.
 */
function searchMakeModel(url: string): { make: string | null; model: string | null } {
  try {
    const segs = new URL(url).pathname.split("/").filter(Boolean).map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
    return { make: segs[2] ?? null, model: segs[3] ?? null };
  } catch {
    return { make: null, model: null };
  }
}

function marketFromUrl(url: string): Market | null {
  for (const [key, prefix] of Object.entries(HOST)) {
    if (url.startsWith(prefix)) return toMarket(key) ?? null;
  }
  return null;
}

const capitalise = (value: string): string =>
  value.split(/[\s-]+/).map((w) => (w[0]?.toUpperCase() ?? "") + w.slice(1)).join("-");

/** `laytime` is days on market; the date it implies survives later runs. */
function daysAgo(value: number | null): string | null {
  if (value === null || !Number.isFinite(value) || value < 0) return null;
  const day = new Date();
  day.setDate(day.getDate() - Math.round(value));
  return day.toISOString().slice(0, 10);
}

const MONTHS: Readonly<Record<string, string>> = {
  jan: "01", feb: "02", "mär": "03", mar: "03", apr: "04", mai: "05", may: "05",
  jun: "06", jul: "07", aug: "08", sep: "09", okt: "10", oct: "10", nov: "11", dez: "12", dec: "12",
};

function monthYear(value: string | null): string | null {
  if (value === null) return null;
  const match = /([A-Za-zÄäÖöÜü]{3})\.?\s+((?:19|20)\d{2})/.exec(value);
  const month = MONTHS[(match?.[1] ?? "").toLowerCase()];
  if (match === null || month === undefined) return registrationToIso(value);
  return `${match[2] ?? ""}-${month}`;
}

/** "Nissan Skyline: 30 Angebote", "BMW 330: 4.398 Angebote", "Honda S 2000 Occasionen: 5 Autos": the last number of the heading. */
function offersStated(html: string): number | null {
  const heading = visibleText(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "");
  const numbers = heading.match(/\d[\d.']*/g);
  const last = numbers?.[numbers.length - 1];
  return last === undefined ? null : Number.parseInt(last.replace(/\D/g, ""), 10);
}

/** "Seite 2 von 177", "Pagina 2 di 40", "Página 2 de 12", "Strona 2 z 9". */
function pagesStated(html: string): { page: number; pages: number } | null {
  const heading = visibleText(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "");
  const found = /^\s*\p{L}+\s+(\d+)\s+\p{L}{1,3}\s+(\d+)/u.exec(heading);
  return found === null ? null : { page: Number(found[1]), pages: Number(found[2]) };
}

function pageOf(url: string): number {
  try {
    return Number.parseInt(new URL(url).searchParams.get("page") ?? "1", 10) || 1;
  } catch {
    return 1;
  }
}