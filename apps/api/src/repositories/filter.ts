import {
  HOLD, MODEL_FAMILY_MIN_CHARS, PLACEHOLDER_PRICE_BELOW_EUR, TYPO_MIN_LENGTH, compactName, modelTerms, psToWatt,
  searchWords, type Criteria, type Period,
} from "@carscope/core";
import { makeSpellings, splitMakeModel } from "@carscope/collector";
import type { SqlRow } from "../db/index.ts";

export interface ResultRow extends SqlRow {
  id: string; make: string; model: string; variant: string | null;
  body_style: string | null; first_registration: string | null;
  mileage_km: number | null; power_w: number | null;
  fuel: string | null; gearbox: string | null;
  seller_type: string | null; seller_name: string | null;
  market: string; city: string | null; postal_code: string | null;
  current_price: number; first_price: number | null; held_reason: string | null;
  price_changes: number; days_listed: number | null;
  photo_count: number; thumb_path: string | null; thumb_url: string | null;
  first_seen_at: string; first_listed_at: string | null; delisted_at: string | null; days_listed_exact: number;
  sources: string | null; listing_url: string | null;
}

export type Param = string | number;

/**
 * A car removed by hand stays out of every list, feed and statistic, whether or
 * not its adverts are still live. `delisted_at` cannot carry this: a re-scrape
 * clears it whenever the advert is seen again.
 */
export const HIDDEN_EXCLUDED = "v.hidden_at IS NULL";

/**
 * A held car is stored but not aggregated: a wanted ad is no car, and a car with
 * a placeholder price has no price yet. Unlike a hidden car it releases itself.
 */
export const HELD_EXCLUDED = "v.held_reason IS NULL";

/** A wanted ad never takes part in matching: it describes a search, not a car. */
export const NOT_WANTED = `(v.held_reason IS NULL OR v.held_reason <> '${HOLD.wanted}')`;

/**
 * The one definition of what a car costs, as the CTE `latest` (take `pick = 1`):
 * the lowest latest price among the portals that still list it, or among all of
 * them when none does. `first_at` and `first_amount` belong to the portal that
 * gives the price, and changes are counted per portal, so two portals asking
 * different amounts are not a price change. Placeholder rows count only for a
 * car that has nothing else.
 *
 * `cars` names the vehicles to price. It is required: the windows below sort every
 * snapshot they are given, so a query prices only the cars it can return.
 */
export const carPrice = (cars: "= ?" | "IN (SELECT id FROM candidate)"): string => `
  snapshot AS (
    SELECT vehicle_id, source_id, observed_at, base_amount,
           base_amount >= ${PLACEHOLDER_PRICE_BELOW_EUR} AS is_real,
           MAX(base_amount >= ${PLACEHOLDER_PRICE_BELOW_EUR}) OVER (PARTITION BY vehicle_id) AS has_real
    FROM price_snapshots WHERE vehicle_id ${cars}
  ),
  step AS (
    SELECT vehicle_id, source_id, observed_at, base_amount,
           LAG(base_amount) OVER source AS previous,
           FIRST_VALUE(base_amount) OVER source AS first_amount,
           FIRST_VALUE(observed_at) OVER source AS first_at,
           ROW_NUMBER() OVER (PARTITION BY vehicle_id, source_id ORDER BY observed_at DESC) AS age
    FROM snapshot WHERE is_real = has_real
    WINDOW source AS (PARTITION BY vehicle_id, source_id ORDER BY observed_at)
  ),
  per_source AS (
    SELECT vehicle_id, source_id,
           MAX(CASE WHEN age = 1 THEN base_amount END) AS amount,
           MAX(CASE WHEN age = 1 THEN observed_at END) AS at,
           MAX(first_amount) AS first_amount,
           MAX(first_at) AS first_at,
           SUM(previous IS NOT NULL AND previous <> base_amount) AS changes,
           EXISTS (SELECT 1 FROM listings l WHERE l.vehicle_id = step.vehicle_id
                   AND l.source_id = step.source_id AND l.delisted_at IS NULL) AS live
    FROM step GROUP BY vehicle_id, source_id
  ),
  latest AS (
    SELECT vehicle_id, source_id, amount, at, first_amount, first_at,
           SUM(changes) OVER (PARTITION BY vehicle_id) AS changes,
           ROW_NUMBER() OVER (PARTITION BY vehicle_id ORDER BY live DESC, amount, first_at, source_id) AS pick
    FROM per_source
  )`;

const YEAR ="CAST(substr(v.first_registration, 1, 4) AS INTEGER)";

/**
 * Where one search word has to appear. The same shape decides both what a query
 * returns and, in the period statistics, which cars carry a word, so it is
 * written once.
 */
export function textClause(word: string): { sql: string; params: Param[] } {
  const patterns = likePatterns(word);
  const anyOf = (column: string, count: number): string =>
    Array.from({ length: count }, () => `${column} LIKE ? ESCAPE '\\'`).join(" OR ");

  // A word that carries a digit is one name however it is spaced: "MX 5" and
  // "S 2000" are found by "mx5" and "s2000". A word of letters alone is not
  // squeezed, or "gti" would be found in "GT Individual".
  const squeezedWord = /\d/.test(word) ? compactName(word) : "";
  const squeezed = squeezedWord === "" ? [] : likePatterns(squeezedWord);

  // A make is the same make however it is written: "VW" finds a Volkswagen.
  const makes = makeSpellings(word);
  const make = makes.length === 0 ? "" : `OR replace(lower(v.make), ' ', '-') IN (${makes.map(() => "?").join(",")})`;

  return {
    sql: `(
      ${anyOf(NAME, patterns.length)}
      ${squeezed.length === 0 ? "" : `OR ${anyOf(squeeze(NAME), squeezed.length)}`}
      ${make}
      OR EXISTS (SELECT 1 FROM listings l WHERE l.vehicle_id = v.id AND (
        ${anyOf("l.title", patterns.length)}
        ${squeezed.length === 0 ? "" : `OR ${anyOf(squeeze("l.title"), squeezed.length)}`}
      ))
    )`,
    params: [...patterns, ...squeezed, ...makes, ...patterns, ...squeezed],
  };
}

const NAME = "v.make || ' ' || v.model || ' ' || COALESCE(v.variant, '')";

const CODE = /^([a-z]{1,3})(\d{1,3})$/;

/**
 * Whether a car's name or a title carries a code of the same shape as the word:
 * the same letters and as many digits. Null when the word is no such code.
 */
function siblingCode(word: string): { sql: string; params: Param[] } | null {
  const shape = CODE.exec(word.toLowerCase());
  if (shape === null) return null;
  const pattern = `*[^a-z0-9]${shape[1] ?? ""}${"[0-9]".repeat((shape[2] ?? "").length)}[^a-z0-9]*`;
  const padded = (column: string): string => `' ' || lower(${column}) || ' '`;
  return {
    sql: `(${padded(NAME)} GLOB ? OR EXISTS (SELECT 1 FROM listings l WHERE l.vehicle_id = v.id AND ${padded("l.title")} GLOB ?))`,
    params: [pattern, pattern],
  };
}
/** Without the separators people put into a model name. */
const squeeze = (column: string): string => `replace(replace(replace(${column}, ' ', ''), '-', ''), '.', '')`;

const TYPO_MAX_LENGTH = 20;

/**
 * The word itself and, for a word long enough, every spelling one typo away
 * (a letter missing, wrong or extra), so "Skylin" is found by "skyline". It
 * mirrors the collector's check, which is why a car it stored is also listed.
 */
function likePatterns(word: string): string[] {
  const letters = [...word].map(escapeLike);
  const around = (middle: string[]): string => `%${middle.join("")}%`;
  const patterns = new Set([around(letters)]);
  // A longer word is not a model name. The cap keeps a hostile query string from
  // growing the OR chain past what SQLite parses (expression depth 1000).
  if (letters.length >= TYPO_MIN_LENGTH && letters.length <= TYPO_MAX_LENGTH) {
    letters.forEach((_, i) => {
      patterns.add(around(letters.filter((__, j) => j !== i)));
      patterns.add(around(letters.map((l, j) => (j === i ? "_" : l))));
    });
    for (let i = 0; i <= letters.length; i++) {
      patterns.add(around([...letters.slice(0, i), "_", ...letters.slice(i)]));
    }
  }
  return [...patterns];
}

/**
 * Turns neutral criteria into a parameterised WHERE clause. Every value is bound,
 * never interpolated, and the clause is the only place criteria become SQL.
 *
 * The price range comes back apart: it reads the CTE `latest`, while `where`
 * reads the vehicle alone and so can choose the cars that get a price.
 */
export function buildFilter(
  c: Criteria,
  activeOnly: boolean,
  periods: readonly Period[] = [],
  held = false,
  lenient = false,
): { where: string; params: Param[]; price: { where: string; params: Param[] } } {
  const clauses: string[] = [HIDDEN_EXCLUDED, held ? "v.held_reason IS NOT NULL" : HELD_EXCLUDED];
  const params: Param[] = [];

  if (activeOnly) clauses.push("v.delisted_at IS NULL");

  for (const word of searchWords(c)) {
    const said = textClause(word);
    const period = periods.find((p) => p.token === word.toLowerCase());

    if (period === undefined) {
      clauses.push(said.sql);
      params.push(...said.params);
    } else {
      // The word names a period, so a car built in it counts even when the
      // advert never says the word. Cars that do say it still match, whatever
      // their registration year, so this only ever adds.
      // A car that names another code of the same kind (an R33 in a search for the R34)
      // says which period it is from, and it is not this one.
      const sibling = siblingCode(word);
      clauses.push(`(${said.sql} OR ((${YEAR} BETWEEN ? AND ?)${sibling === null ? "" : ` AND NOT ${sibling.sql}`}))`);
      params.push(...said.params, period.fromYear, period.toYear, ...(sibling?.params ?? []));
    }
  }

  // The words above may be met by any listing's title, which lets a car with
  // another model (a Stagea advertised as Skyline gear) through. The vehicle's
  // own model has the last word.
  //
  // The web client sends make, model and text as one string, so the model is
  // read from the same split the collector uses, not from `c.model` alone.
  const searchedModel = splitMakeModel(c).model;
  const terms = searchedModel === null ? [] : modelTerms(searchedModel);
  if (terms.length > 0) {
    // The model field agrees when it holds the searched name, when one name opens
    // the other (a 330i filed under "330"), or when it holds no model at all but
    // a generation code read from a title ("E46"), and the advert names the model.
    const patterns = terms.flatMap(likePatterns);
    const model = squeeze("v.model");
    const named = terms.map(textClause);
    clauses.push(`(
      ${patterns.map(() => `${model} LIKE ? ESCAPE '\\'`).join(" OR ")}
      OR (length(${model}) >= ${String(MODEL_FAMILY_MIN_CHARS)} AND (${terms.map(() => `? LIKE ${model} || '%'`).join(" OR ")}))
      OR (v.model GLOB '*[0-9]*' AND (${named.map((n) => n.sql).join(" OR ")}))
    )`);
    params.push(...patterns, ...terms, ...named.flatMap((n) => n.params));
  }

  // A car that does not state a value cannot be placed in a range. Strictly it is
  // left out; `lenient` lets it through, so the number left out can be counted.
  const between = (column: string, min: number | null, max: number | null, scale = (n: number): number => n): void => {
    const unknown = lenient ? `${column} IS NULL OR ` : "";
    if (min !== null) { clauses.push(`(${unknown}${column} >= ?)`); params.push(scale(min)); }
    if (max !== null) { clauses.push(`(${unknown}${column} <= ?)`); params.push(scale(max)); }
  };

  between("v.mileage_km", c.mileageKm.min, c.mileageKm.max);
  between("v.power_w", c.powerPs.min, c.powerPs.max, psToWatt);
  between(YEAR, c.registrationYear.min, c.registrationYear.max);

  const price: { clauses: string[]; params: Param[] } = { clauses: ["1"], params: [] };
  if (c.priceEur.min !== null) { price.clauses.push("latest.amount >= ?"); price.params.push(c.priceEur.min); }
  if (c.priceEur.max !== null) { price.clauses.push("latest.amount <= ?"); price.params.push(c.priceEur.max); }

  const equals = (column: string, value: string | null): void => {
    if (value !== null && value !== "") { clauses.push(`${column} = ?`); params.push(value); }
  };
  equals("v.fuel", c.fuel);
  equals("v.gearbox", c.gearbox);
  equals("v.seller_type", c.sellerType);
  equals("v.body_style", c.bodyStyle);

  if (c.markets.length > 0) {
    clauses.push(`v.market IN (${c.markets.map(() => "?").join(",")})`);
    params.push(...c.markets);
  }
  if (c.excludeDamaged) clauses.push("(v.damaged IS NULL OR v.damaged = 0)");

  return {
    where: clauses.join(" AND "), params,
    price: { where: price.clauses.join(" AND "), params: price.params },
  };
}

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (m) => `\\${m}`);
