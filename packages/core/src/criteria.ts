import type { BodyStyle, Fuel, Gearbox, Market, SellerType } from "./vehicle.ts";

export interface Range {
  readonly min: number | null;
  readonly max: number | null;
}

/**
 * Frozen because it is shared. An unbounded range is the same value everywhere,
 * so one object serves every reader, and freezing turns a write through a
 * shallow copy into an immediate TypeError instead of silently editing the
 * constant every other caller is holding.
 */
export const EMPTY_RANGE: Range = Object.freeze({ min: null, max: null });

/** A fresh unbounded range. Use this wherever the result will be written to. */
export const emptyRange = (): Range => ({ min: null, max: null });

/** Source-neutral search. Adapters translate it; the core filters what they cannot. */
export interface Criteria {
  readonly text: string;
  readonly make: string | null;
  readonly model: string | null;
  readonly priceEur: Range;
  readonly mileageKm: Range;
  readonly registrationYear: Range;
  readonly powerPs: Range;
  readonly fuel: Fuel | null;
  readonly gearbox: Gearbox | null;
  readonly sellerType: SellerType | null;
  readonly bodyStyle: BodyStyle | null;
  readonly excludeDamaged: boolean;
  readonly markets: readonly Market[];
  readonly postalCode: string | null;
  readonly radiusKm: number | null;
}

export const CRITERION = {
  text: "text", make: "make", model: "model", priceEur: "priceEur",
  mileageKm: "mileageKm", registrationYear: "registrationYear", powerPs: "powerPs",
  fuel: "fuel", gearbox: "gearbox", sellerType: "sellerType", bodyStyle: "bodyStyle",
  excludeDamaged: "excludeDamaged", markets: "markets", area: "area",
} as const;

export type CriterionKey = (typeof CRITERION)[keyof typeof CRITERION];

/**
 * The empty search, for comparing against and for spreading over. Frozen all the
 * way down: its four ranges are one shared object, so a caller that spreads it
 * and then writes to `priceEur.min` would otherwise reach `mileageKm`,
 * `registrationYear` and `powerPs` as well, and the constant itself.
 *
 * Anything that will be edited wants `emptyCriteria()` instead.
 */
export const EMPTY_CRITERIA: Criteria = Object.freeze({
  text: "", make: null, model: null,
  priceEur: EMPTY_RANGE, mileageKm: EMPTY_RANGE,
  registrationYear: EMPTY_RANGE, powerPs: EMPTY_RANGE,
  fuel: null, gearbox: null, sellerType: null, bodyStyle: null,
  excludeDamaged: false, markets: Object.freeze([]), postalCode: null, radiusKm: null,
});

/** An empty search with nothing shared, safe to hand to a form. */
export const emptyCriteria = (): Criteria => ({
  ...EMPTY_CRITERIA,
  priceEur: emptyRange(),
  mileageKm: emptyRange(),
  registrationYear: emptyRange(),
  powerPs: emptyRange(),
  markets: [],
});

/**
 * An independent copy. The nested ranges and the market list are rebuilt, so
 * editing the copy never reaches the original.
 */
export const copyCriteria = (criteria: Criteria): Criteria => ({
  ...criteria,
  priceEur: { ...criteria.priceEur },
  mileageKm: { ...criteria.mileageKm },
  registrationYear: { ...criteria.registrationYear },
  powerPs: { ...criteria.powerPs },
  markets: [...criteria.markets],
});

export function withinRange(value: number | null, range: Range): boolean {
  if (value === null) return range.min === null && range.max === null;
  if (range.min !== null && value < range.min) return false;
  if (range.max !== null && value > range.max) return false;
  return true;
}

export function rangeIsValid(range: Range): boolean {
  return range.min === null || range.max === null || range.min <= range.max;
}

/**
 * Countries a source should be queried for: the search's choice, or all it
 * covers. Generic over the source's own market type so callers keep it and do
 * not have to assert the result back into `Market[]`.
 */
export function marketsFor<T extends string>(
  criteria: Pick<Criteria, "markets">,
  supported: readonly T[],
): T[] {
  if (criteria.markets.length === 0) return [...supported];
  const wanted = new Set<string>(criteria.markets);
  return supported.filter((market) => wanted.has(market));
}

export function invalidRanges(c: Criteria): CriterionKey[] {
  const pairs: readonly [CriterionKey, Range][] = [
    [CRITERION.priceEur, c.priceEur],
    [CRITERION.mileageKm, c.mileageKm],
    [CRITERION.registrationYear, c.registrationYear],
    [CRITERION.powerPs, c.powerPs],
  ];
  return pairs.filter(([, r]) => !rangeIsValid(r)).map(([k]) => k);
}

/**
 * What a portal is asked, as opposed to what the reader sees. A price, a
 * mileage or a power range sent to the portal makes a car vanish from the
 * answer the day it is repriced across the limit, and the run reads that as
 * "removed". Cards show no power at all, so a power range also drops every
 * car whose seller left it out. These are applied when the list is built, from
 * what was stored; the portal only narrows by what never changes on a car.
 */
export function portalCriteria(c: Criteria): Criteria {
  return { ...c, priceEur: emptyRange(), mileageKm: emptyRange(), powerPs: emptyRange() };
}

/** Each word becomes its own SQL clause, so their number is bounded. */
export const MAX_SEARCH_WORDS = 8;

/** The words a search is made of: the make and model fields plus the free text. */
export const searchWords = (c: Criteria): string[] =>
  [c.make, c.model, c.text].filter(Boolean).join(" ").trim().split(/\s+/).filter(Boolean);

/** Search words, lowercased and stripped of separators. */
export function textTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

/**
 * Names a model is also sold or searched under: the chassis codes of the
 * Skyline are what buyers type, while portals file the car under "Skyline".
 */
export const MODEL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  skyline: ["r32", "r33", "r34"],
};

/** Letters and digits only, so "S 2000", "S-2000" and "s2000" are one name. */
export const compactName = (text: string): string => textTokens(text).join("");

const CODE_WITH_ENGINE_LETTER = /^(\d{3})([id])$/;

/**
 * The ways one model code is written. BMW puts a C into the code of a coupé or a
 * convertible, so a 330Ci is a 330i and a 330Cd a 330d. An X for all-wheel
 * drive makes another model and is not a spelling.
 */
export function nameSpellings(name: string): string[] {
  const whole = compactName(name);
  const code = CODE_WITH_ENGINE_LETTER.exec(whole);
  return code === null ? [whole] : [whole, `${code[1] ?? ""}c${code[2] ?? ""}`];
}

/** How many neighbouring words may spell one name: "C 200", "MX 5", "330 C i". */
const NAME_WINDOW = 3;

/**
 * Whether a name stands in a text. A name that carries a digit is found however
 * it is spaced, by reading neighbouring words as one. A name of letters alone
 * must be a word of its own: joined words would find "GTI" in "GT Individual".
 */
export function containsName(haystack: string, name: string): boolean {
  const [wanted = "", ...others] = nameSpellings(name);
  if (wanted === "") return true;
  if (others.some((other) => containsName(haystack, other))) return true;
  const tokens = textTokens(haystack);
  const widest = /\d/.test(wanted) ? NAME_WINDOW : 1;
  for (let start = 0; start < tokens.length; start += 1) {
    for (let width = 1; width <= widest && start + width <= tokens.length; width += 1) {
      if (sameWord(tokens.slice(start, start + width).join(""), wanted)) return true;
    }
    // "Golf8" and "Golf5" are a Golf with its generation written on.
    const token = tokens[start] ?? "";
    if (wanted.length >= MODEL_FAMILY_MIN_CHARS && !/\d/.test(wanted)
      && token.startsWith(wanted) && GENERATION_DIGITS.test(token.slice(wanted.length))) return true;
  }
  return false;
}

const GENERATION_DIGITS = /^\d{1,2}$/;

/**
 * The searched model as one name, plus every alias of it, in both directions.
 * The name is kept whole: "MX-5" read as two words would accept any 5.
 */
export function modelTerms(searchedModel: string): string[] {
  const whole = compactName(searchedModel);
  const terms = new Set(whole === "" ? [] : [whole]);
  for (const term of [...terms]) {
    for (const alias of MODEL_ALIASES[term] ?? []) terms.add(alias);
    for (const [name, aliases] of Object.entries(MODEL_ALIASES)) {
      if (aliases.includes(term)) terms.add(name);
    }
  }
  return [...terms];
}

/**
 * A car whose own model field names a different model is not a match, however
 * often its title mentions the searched one (a Stagea advertised as running
 * Skyline gear). A missing model decides nothing.
 */
export function modelAgrees(listedModel: string | null | undefined, terms: readonly string[]): boolean {
  if (terms.length === 0 || !listedModel?.trim()) return true;
  const listed = compactName(listedModel);
  return terms.some((term) => containsName(listedModel, term) || sameFamily(listed, term));
}

/** Shortest name that can stand for a family of models. */
export const MODEL_FAMILY_MIN_CHARS = 3;

/** A portal files a 330i under "330" and a Golf Plus under "Golf Plus": one name opens the other. */
function sameFamily(listed: string, term: string): boolean {
  if (listed.length < MODEL_FAMILY_MIN_CHARS || term.length < MODEL_FAMILY_MIN_CHARS) return false;
  return listed.startsWith(term) || term.startsWith(listed);
}

/**
 * Every token must appear in the haystack, as a substring or, for a word long
 * enough to survive it, with one typo ("Skylin" for "Skyline").
 */
export function matchesText(haystack: string, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  const hay = haystack
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const words = textTokens(hay);
  return tokens.every((token) => hay.includes(token) || words.some((w) => sameWord(w, token)));
}

const HAS_DIGIT = /\d/;

/** Whether a word may be found one typo away: long enough, and a word rather than a code. */
export const toleratesTypo = (word: string): boolean => word.length >= TYPO_MIN_LENGTH && !HAS_DIGIT.test(word);

/** Shortest word that may differ by one typo; shorter ones are other words (r32 and r33). */
export const TYPO_MIN_LENGTH = 5;

/** Equal, or one edit apart when both words are long enough that one edit is a typo, not another word. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < TYPO_MIN_LENGTH || b.length < TYPO_MIN_LENGTH) return false;
  // A code is exact: 330xi and 330ci, S2000 and S3000 are one letter apart and different cars.
  if (HAS_DIGIT.test(a) || HAS_DIGIT.test(b)) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}
