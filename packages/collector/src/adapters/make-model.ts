import { containsName, textTokens, type Criteria } from "@carscope/core";
import { MOBILE_DE_MAKES, makeLabel, makeSpellings, normaliseMake } from "./mobilede-makes.ts";

export interface MakeModel {
  readonly make: string | null;
  readonly model: string | null;
  /** Everything after the model, kept for verifying results rather than querying. */
  readonly rest: string;
}

const MAX_MAKE_WORDS = 3;
const SHORT_MODEL_CHARS = 2;

export { makeLabel, makeSpellings, normaliseMake };

/**
 * Where a title stops naming the make, counted in its words, or -1 when it never
 * names it. A make written twice ("Volkswagen VW Golf") is skipped as one.
 */
export function wordsAfterMake(title: string, make: string): string[] | null {
  const wanted = normaliseMake(make);
  const words = title.split(/\s+/).filter(Boolean);
  const makeAt = (start: number): number => {
    for (let length = Math.min(MAX_MAKE_WORDS, words.length - start); length >= 1; length -= 1) {
      if (normaliseMake(words.slice(start, start + length).join(" ")) === wanted) return length;
    }
    return 0;
  };
  // Only a make of one word is skipped when it is repeated in another spelling. "Land Rover Range
  // Rover Sport" names a model that happens to be an alias of its make.
  const repeats = !wanted.includes("-");
  for (let start = 0; start < words.length; start += 1) {
    let end = start + makeAt(start);
    if (end === start) continue;
    for (let length = repeats ? makeAt(end) : 0; length > 0; length = makeAt(end)) end += length;
    return words.slice(end);
  }
  return null;
}

export const isKnownMake = (value: string): boolean => normaliseMake(value) in MOBILE_DE_MAKES;

/**
 * Portals search by make and model, not by free text: mobile.de wants a numeric
 * make id and AutoScout24 puts the make in the URL path. Free text therefore has
 * to be split first.
 *
 * Makes can run to several words (Alfa Romeo, Land Rover, Aston Martin), so the
 * longest window that names a known make wins. Anything after the model stays as
 * free text and is used to verify results, not to query.
 */
export function splitMakeModel(c: Criteria): MakeModel {
  if (c.make) {
    return { make: c.make, model: c.model, rest: c.text.trim() };
  }

  const words = c.text.trim().split(/\s+/).filter(Boolean);

  for (let start = 0; start < words.length; start += 1) {
    for (let length = Math.min(MAX_MAKE_WORDS, words.length - start); length >= 1; length -= 1) {
      const candidate = words.slice(start, start + length).join(" ");
      if (!isKnownMake(candidate)) continue;

      const after = words.slice(start + length);
      return {
        make: candidate,
        model: c.model ?? modelFrom(after),
        rest: [...words.slice(0, start), ...after].join(" "),
      };
    }
  }
  return { make: null, model: c.model, rest: c.text.trim() };
}

/**
 * Portal model slugs are usually one word: golf, skyline, 3er. The exception is
 * a bare letter code whose number follows it, as in "C 200"; a trim name after a
 * complete code, as in "A4 Avant", is not part of the model.
 */
function modelFrom(words: readonly string[]): string | null {
  const first = words[0];
  if (first === undefined) return null;
  const next = words[1];
  const isBareCode = first.length <= SHORT_MODEL_CHARS && !/\d/.test(first);
  if (isBareCode && next !== undefined && /^\d+$/.test(next)) return `${first} ${next}`;
  return first;
}

/** A name of this length, written in letters alone, is a model and not a generation code or a trim. */
const MODEL_WORD_MIN_CHARS = 4;
/** How far behind the make the searched model may stand and still be what the advert is about. */
const MODEL_NEAR_MAKE_WORDS = 3;

/**
 * Portals without a model field put the model right after the make. "Nissan
 * Stagea RS4 ... Skyline V6" is a Stagea that mentions a Skyline. "BMW E46 330i"
 * and "BMW Touring 330i" are 330i: a generation code is no model, and the
 * searched model follows at once. "Golf 7 GTI VW Volkswagen Audi A3" is a Golf:
 * the model stands before the make.
 */
export function anotherModelLeads(title: string, make: string | null, terms: readonly string[]): boolean {
  const after = make === null ? null : wordsAfterMake(title, make);
  if (after === null) return false;
  const words = textTokens(after.join(" "));
  const lead = words[0];
  if (lead === undefined || lead.length < MODEL_WORD_MIN_CHARS || /\d/.test(lead)) return false;
  const before = title.slice(0, Math.max(0, title.length - after.join(" ").length));
  const near = words.slice(0, MODEL_NEAR_MAKE_WORDS).join(" ");
  return !terms.some((term) => containsName(near, term) || containsName(before, term));
}

const DENIALS: ReadonlySet<string> = new Set(["kein", "keine", "keinen", "nicht", "no", "not", "statt"]);

/**
 * Whether a text offers the model rather than only naming it: "(no MX-5)" and
 * "kein GTI" say what the car is not.
 */
export function offersName(text: string, terms: readonly string[]): boolean {
  const tokens = textTokens(text);
  for (let start = 0; start < tokens.length; start += 1) {
    for (let width = 1; width <= MODEL_NEAR_MAKE_WORDS && start + width <= tokens.length; width += 1) {
      const here = tokens.slice(start, start + width).join(" ");
      const withoutFirst = tokens.slice(start + 1, start + width).join(" ");
      const named = terms.some((term) => containsName(here, term) && !(width > 1 && containsName(withoutFirst, term)));
      if (!named) continue;
      if (!DENIALS.has(tokens[start - 1] ?? "")) return true;
      break;
    }
  }
  return false;
}
