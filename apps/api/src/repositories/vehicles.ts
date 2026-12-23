import { randomUUID } from "node:crypto";
import {
  ATTRIBUTE_MILEAGE_KM, BASE_CURRENCY, DAY_MS, EMPTY_CRITERIA, coreYears, displayName, identityKey, inferPeriod, settledYears,
  emptyRange, holdReason, isSameVehicle, matchRank, normaliseName, variantWithoutName, monthlyObservations, lastPriceChange, PLACE_MILEAGE_SHARE, PLACEHOLDER_PRICE_BELOW_EUR, searchWords, toMarket,
  type CarObservation, type MatchInput, type Period, type PeriodEvidence,
  type Photo, type PriceSnapshot, type RawListing, type SourceAdapter,
  type VehicleWithPrice, type Listing, type PricedListing, type Criteria, type Market, type Vehicle,
} from "@carscope/core";
import { isKnownMake, splitMakeModel, wordsAfterMake, type GalleryState, type ResolvedVehicle } from "@carscope/collector";
import { allRows, changed, getRow, transaction, type Db, type SqlRow } from "../db/index.ts";
import { buildFilter, carPrice, HELD_EXCLUDED, HIDDEN_EXCLUDED, NOT_WANTED, textClause, type Param, type ResultRow } from "./filter.ts";
import {
  toListing, toPhoto, toSnapshot, toVehicle,
  type ListingRow, type PhotoRow, type SnapshotRow, type VehicleRow,
} from "./rows.ts";

type CandidateRow = VehicleRow & { latest_price: number | null; title: string | null; titles: string | null };

/** Never part of a listing title, so it can separate the titles of one car. */
const TITLE_SEPARATOR = String.fromCharCode(31);

function toMatchInput(c: CandidateRow, market: Market, fallbackPrice: number): MatchInput {
  return {
    make: c.make, model: c.model,
    firstRegistration: c.first_registration,
    mileageKm: c.mileage_km,
    market,
    sellerName: c.seller_name,
    priceBase: c.latest_price ?? fallbackPrice,
    imageHash: c.image_hash,
    powerW: c.power_w,
    gearbox: c.gearbox,
    title: c.title ?? [c.make, c.model, c.variant].filter(Boolean).join(" "),
    city: c.city,
    postalCode: c.postal_code,
    sellerType: c.seller_type,
    // An aggregator card keeps its words in the subtitle, which is the stored variant.
    titles: [...(c.titles === null ? [] : c.titles.split(TITLE_SEPARATOR)), ...(c.variant === null ? [] : [c.variant])],
  };
}

const CANDIDATE_COLUMNS = `
  v.*, v.rowid AS seq, (
    SELECT ps.base_amount FROM price_snapshots ps
    WHERE ps.vehicle_id = v.id ORDER BY ps.observed_at DESC LIMIT 1
  ) AS latest_price, (
    SELECT l.title FROM listings l WHERE l.vehicle_id = v.id ORDER BY l.first_seen_at LIMIT 1
  ) AS title, (
    SELECT group_concat(l.title, char(31)) FROM listings l WHERE l.vehicle_id = v.id
  ) AS titles`;
/** A `since()` row: the search shape plus the rowid cursor. */
export type FeedRow = ResultRow & { seq: number };
interface SpanRow extends SqlRow { id: string; from_at: string; to_at: string }
interface PriceRow extends SqlRow { id: string; at: string; amount: number }
interface EndedRow extends SqlRow { id: string; source_id: string; at: string }
interface CarPriceRow extends SqlRow { source_id: string; amount: number; at: string; first_at: string; changes: number }
interface DetailStateRow extends SqlRow { detail_fetched_at: string | null; photos: number; bare: number; stale: number }
interface ListingOwnerRow extends SqlRow { vehicle_id: string }
interface CountRow extends SqlRow { n: number }
interface HashRow extends SqlRow { image_hash: string | null }
interface IdRow extends SqlRow { id: string }
interface NameRow extends SqlRow {
  id: string; make: string; model: string; first_registration: string | null;
  mileage_km: number | null; market: string; title: string | null;
}
interface CountsRow extends SqlRow {
  vehicles: number; listed: number; held: number; hidden: number;
  listings: number; snapshots: number; photos: number; photos_on_disk: number;
}
interface HoldListingRow extends SqlRow { title: string; url: string }
interface HoldRow extends SqlRow {
  make: string; model: string; description: string | null;
  held_reason: string | null; held_released_at: string | null; price: number | null;
}
interface YearRow extends SqlRow { year: number; cars: number }
interface SeenRow extends SqlRow { source_listing_id: string }
interface OwnPriceRow extends SqlRow { price_base: number; price_at: string | null }
interface SeriesRow extends SqlRow { amounts: number; same: number | null }
interface SpanStateRow extends SqlRow {
  first_at: string | null; last_at: string | null; live: number | null; ended_at: string | null; adverts: number;
}
/** What one advert states, as stored in listing_facts. */
interface FactRow extends SqlRow {
  listing_id: string; make: string; model: string; variant: string | null; first_registration: string | null;
  mileage_km: number | null; power_w: number | null; gearbox: string | null; seller_type: string | null;
  seller_name: string | null; market: string; postal_code: string | null; city: string | null;
  price_base: number; inherited: number;
}
/** An advert with its own facts and the car it currently sits on. */
interface AdvertRow extends SqlRow {
  advert_id: string; vehicle_id: string; seq: number; title: string; first_seen_at: string; source_id: string;
  image_hash: string | null; make: string; model: string; variant: string | null; first_registration: string | null;
  mileage_km: number | null; power_w: number | null; gearbox: string | null; seller_type: string | null;
  seller_name: string | null; market: string; postal_code: string | null; city: string | null;
  price_base: number; inherited: number;
}

function advertInput(row: AdvertRow, market: Market): MatchInput {
  return {
    make: row.make, model: row.model, firstRegistration: row.first_registration, mileageKm: row.mileage_km,
    market, sellerName: row.seller_name, priceBase: row.price_base, imageHash: row.image_hash, powerW: row.power_w,
    gearbox: row.gearbox, title: row.title, city: row.city, postalCode: row.postal_code, sellerType: row.seller_type,
    titles: row.variant === null ? [row.title] : [row.title, row.variant],
    seenYear: Number(row.first_seen_at.slice(0, 4)),
  };
}

interface EvidenceRow extends SqlRow {
  with_token: number | null; with_from: number | null; with_to: number | null;
  total: number; total_from: number | null; total_to: number | null;
}

const YEAR = "CAST(substr(v.first_registration, 1, 4) AS INTEGER)";

/** Placeholder source for a vehicle that has no snapshot yet; never persisted. */
const UNKNOWN_SOURCE = "unknown";

/** Exactly the fields a detail page may overwrite. Anything else is ignored by design. */
export type VehicleDetailPatch = Partial<Pick<Vehicle,
  | "description" | "powerW" | "gearbox" | "fuel" | "sellerType"
  | "sellerName" | "mileageKm" | "firstRegistration" | "bodyStyle"
>>;

/**
 * The words of a title, without the tags a seller puts in front: "[Suche] Nissan
 * Skyline" names a Nissan, not a make called "[Suche]".
 */
function nameWords(title: string): string[] {
  return title
    .replace(/^(?:\s*(?:\[[^\]]*\]|\([^)]*\))|[^\p{L}\p{N}]+)+/u, "")
    .split(" ")
    .filter((w) => w !== "");
}

/**
 * How an advert's car is named. Settled once, on the way in, so one portal
 * shouting does not put the same car in the list twice over in two spellings.
 * The identity key case-folds anyway, so this changes what is read, not what is
 * matched.
 */
function settledName(raw: RawListing): { make: string; model: string; variant: string | null } {
  const a = raw.attributes;
  const titled = splitMakeModel({ ...EMPTY_CRITERIA, text: raw.title });
  // "Golf 6 GTI" under a portal's make filter: the make is known, and the model is the first word.
  const guess = titled.make === null && a.make
    ? splitMakeModel({ ...EMPTY_CRITERIA, text: `${a.make} ${raw.title}` })
    : titled.make === null ? titled : { ...titled, model: wordsAfterMake(raw.title, titled.make)?.[0] ?? titled.model };
  const named = nameWords(raw.title);
  const make = displayName(a.make ?? guess.make ?? named[0] ?? "unknown");
  const model = displayName(a.model ?? guess.model ?? named.slice(1, 2).join(" ") ?? "unknown");
  const bare = variantWithoutName(a.variant, make, model);
  return { make, model, variant: bare === null ? null : displayName(bare) };
}

/** A car for sale beats an ended one; between equals the later sighting wins. */
function isFresher(a: VehicleRow, b: VehicleRow): boolean {
  const aLive = a.delisted_at === null;
  const bLive = b.delisted_at === null;
  if (aLive !== bLive) return aLive;
  return a.last_seen_at > b.last_seen_at;
}

/** How long an advert that no saved search tracks may go unseen before a run of its source ends it. */
const UNTRACKED_ADVERT_ENDS_AFTER_MS = 14 * DAY_MS;

const VEHICLE_BY_ID = "SELECT * FROM vehicles WHERE id = ?";
const SNAPSHOTS_BY_VEHICLE = "SELECT * FROM price_snapshots WHERE vehicle_id = ? ORDER BY observed_at";

export class VehicleRepository {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  findById(id: string): VehicleWithPrice | null {
    const row = getRow<VehicleRow>(this.#db.prepare(VEHICLE_BY_ID), id);
    if (row === undefined) return null;
    return this.#hydrate(row);
  }

  isVisible(id: string): boolean {
    return getRow<SqlRow>(
      this.#db.prepare(`SELECT 1 FROM vehicles v WHERE v.id = ? AND ${HIDDEN_EXCLUDED} AND ${HELD_EXCLUDED}`),
      id,
    ) !== undefined;
  }

  /** Whether `search` would return this car, asked of this car alone. */
  holds(criteria: Criteria, activeOnly: boolean, id: string): boolean {
    const { where, params, price } = buildFilter(criteria, activeOnly, this.periods(criteria, activeOnly));
    return getRow<SqlRow>(this.#db.prepare(`
      WITH candidate AS (SELECT v.id FROM vehicles v WHERE v.id = ? AND ${where}),
      ${carPrice("IN (SELECT id FROM candidate)")}
      SELECT 1 FROM latest WHERE latest.pick = 1 AND ${price.where}
    `), id, ...params, ...price.params) !== undefined;
  }

  /**
   * Results are filtered by criteria against the whole corpus, not by which
   * saved search collected them. Saving a search schedules collection; it is not
   * a precondition for looking at what is already there.
   */
  search(criteria: Criteria, activeOnly: boolean, held = false, lenient = false): ResultRow[] {
    const { where, params, price } = buildFilter(
      criteria, activeOnly, held ? [] : this.periods(criteria, activeOnly), held, lenient,
    );
    return allRows<ResultRow>(this.#db.prepare(`
      WITH candidate AS (SELECT v.id FROM vehicles v WHERE ${where}),
      ${carPrice("IN (SELECT id FROM candidate)")}
      SELECT
        v.id, v.make, v.model, v.variant, v.body_style, v.first_registration,
        v.mileage_km, v.power_w, v.fuel, v.gearbox, v.seller_type, v.seller_name,
        v.market, v.city, v.postal_code, v.held_reason, v.held_reason,
        latest.amount AS current_price,
        latest.first_amount AS first_price,
        latest.changes AS price_changes,
        v.first_seen_at, v.first_listed_at, v.delisted_at,
        CAST(julianday(COALESCE(v.delisted_at, v.last_seen_at))
             - julianday(COALESCE(v.first_listed_at, v.first_seen_at)) AS INTEGER) AS days_listed,
        CASE WHEN v.first_listed_at IS NULL THEN 0 ELSE 1 END AS days_listed_exact,
        (SELECT COUNT(*) FROM photos p WHERE p.vehicle_id = v.id) AS photo_count,
        (SELECT p.local_path FROM photos p WHERE p.vehicle_id = v.id ORDER BY p.position LIMIT 1) AS thumb_path,
        (SELECT p.url FROM photos p WHERE p.vehicle_id = v.id ORDER BY p.position LIMIT 1) AS thumb_url,
        -- The sources a car was found on: the portal we fetched from, not the
        -- portal an aggregator says the advert originated on.
        (SELECT group_concat(DISTINCT l.source_id)
         FROM listings l WHERE l.vehicle_id = v.id) AS sources,
        (SELECT l.url FROM listings l WHERE l.vehicle_id = v.id ORDER BY l.first_seen_at LIMIT 1) AS listing_url
      FROM vehicles v
      JOIN latest ON latest.vehicle_id = v.id AND latest.pick = 1
      WHERE ${price.where}
      ORDER BY v.last_seen_at DESC, v.rowid
    `), ...params, ...price.params);
  }

  /** For each car, when its shown price last changed; cars whose price never did are absent. */
  priceChanges(vehicleIds: readonly string[]): Map<string, string> {
    const ids = JSON.stringify(vehicleIds);
    const snapshots = allRows<SnapshotRow>(this.#db.prepare(`
      SELECT * FROM price_snapshots WHERE vehicle_id IN (SELECT value FROM json_each(?)) ORDER BY observed_at
    `), ids);
    const ended = this.#endedSources("WHERE vehicle_id IN (SELECT value FROM json_each(?))", ids);
    const byCar = new Map<string, SnapshotRow[]>();
    for (const r of snapshots) byCar.set(r.vehicle_id, [...(byCar.get(r.vehicle_id) ?? []), r]);

    const changes = new Map<string, string>();
    for (const [id, rows] of byCar) {
      const prices = rows.map((r) => ({
        sourceId: r.source_id, observedAt: r.observed_at,
        amount: r.amount, currency: r.currency, baseAmount: r.base_amount,
      }));
      const at = lastPriceChange(prices, ended.get(id) ?? new Map<string, string>());
      if (at !== null) changes.set(id, at);
    }
    return changes;
  }

  /** Per car, the sources whose every advert has ended, with the time the last one did. */
  #endedSources(scope: "" | "WHERE vehicle_id IN (SELECT value FROM json_each(?))", ...params: Param[]): Map<string, Map<string, string>> {
    const rows = allRows<EndedRow>(this.#db.prepare(`
      SELECT vehicle_id AS id, source_id, MAX(delisted_at) AS at
      FROM listings ${scope} GROUP BY vehicle_id, source_id HAVING COUNT(*) = COUNT(delisted_at)
    `), ...params);
    const byCar = new Map<string, Map<string, string>>();
    for (const r of rows) byCar.set(r.id, (byCar.get(r.id) ?? new Map()).set(r.source_id, r.at));
    return byCar;
  }

  /**
   * The change feed a public cursor and a webhook both read: vehicles created
   * after `cursor`, oldest first. `rowid` is assigned at insert, so unlike
   * `first_seen_at` (several resolves can share a millisecond under
   * concurrency), it orders exactly as vehicles were created and every value is
   * distinct. `search()` cannot be reused here: it orders by `last_seen_at DESC`
   * for the browsing view, which would truncate the wrong end of a `LIMIT`.
   */
  since(criteria: Criteria, cursor: number, limit: number): { items: FeedRow[]; nextCursor: number | null } {
    const { where, params, price } = buildFilter(criteria, true);
    const rows = allRows<FeedRow>(this.#db.prepare(`
      WITH candidate AS (SELECT v.id FROM vehicles v WHERE v.rowid > ? AND ${where}),
      ${carPrice("IN (SELECT id FROM candidate)")}
      SELECT
        v.rowid AS seq,
        v.id, v.make, v.model, v.variant, v.body_style, v.first_registration,
        v.mileage_km, v.power_w, v.fuel, v.gearbox, v.seller_type, v.seller_name,
        v.market, v.city, v.postal_code, v.first_seen_at,
        latest.amount AS current_price,
        NULL AS first_price, 0 AS price_changes,
        v.first_listed_at, v.delisted_at,
        CAST(julianday(COALESCE(v.delisted_at, v.last_seen_at))
             - julianday(COALESCE(v.first_listed_at, v.first_seen_at)) AS INTEGER) AS days_listed,
        CASE WHEN v.first_listed_at IS NULL THEN 0 ELSE 1 END AS days_listed_exact,
        (SELECT COUNT(*) FROM photos p WHERE p.vehicle_id = v.id) AS photo_count,
        (SELECT p.local_path FROM photos p WHERE p.vehicle_id = v.id ORDER BY p.position LIMIT 1) AS thumb_path,
        (SELECT p.url FROM photos p WHERE p.vehicle_id = v.id ORDER BY p.position LIMIT 1) AS thumb_url,
        (SELECT group_concat(DISTINCT l.source_id) FROM listings l WHERE l.vehicle_id = v.id) AS sources,
        (SELECT l.url FROM listings l WHERE l.vehicle_id = v.id ORDER BY l.first_seen_at LIMIT 1) AS listing_url
      FROM vehicles v
      JOIN latest ON latest.vehicle_id = v.id AND latest.pick = 1
      WHERE ${price.where}
      ORDER BY v.rowid
      LIMIT ?
    `), cursor, ...params, ...price.params, limit);

    const last = rows[rows.length - 1];
    return { items: rows, nextCursor: last === undefined ? null : last.seq };
  }

  /**
   * One price per car and month, for the monthly history. The price range of the
   * search applies to that month's price, not to the car as a whole.
   */
  observations(criteria: Criteria, sinceIso: string): CarObservation[] {
    const { where, params } = buildFilter({ ...criteria, priceEur: emptyRange() }, false);
    const cars = allRows<SpanRow>(this.#db.prepare(`
      SELECT v.id AS id, COALESCE(v.first_listed_at, v.first_seen_at) AS from_at,
             COALESCE(v.delisted_at, v.last_seen_at) AS to_at
      FROM vehicles v WHERE ${where}
    `), ...params);
    const snapshots = allRows<PriceRow & { source_id: string }>(this.#db.prepare(`
      SELECT ps.vehicle_id AS id, ps.source_id, ps.observed_at AS at, ps.base_amount AS amount
      FROM price_snapshots ps JOIN vehicles v ON v.id = ps.vehicle_id
      WHERE ${where} AND ps.base_amount >= ?
      ORDER BY ps.observed_at
    `), ...params, PLACEHOLDER_PRICE_BELOW_EUR);

    const endedByCar = this.#endedSources("");

    const byCar = new Map<string, { sourceId: string; observedAt: string; baseAmount: number }[]>();
    for (const r of snapshots) {
      const list = byCar.get(r.id) ?? [];
      list.push({ sourceId: r.source_id, observedAt: r.at, baseAmount: r.amount });
      byCar.set(r.id, list);
    }
    const { min, max } = criteria.priceEur;
    return monthlyObservations(
      cars.map((c) => ({
        vehicleId: c.id, from: c.from_at, to: c.to_at,
        prices: byCar.get(c.id) ?? [], endedAt: endedByCar.get(c.id) ?? new Map<string, string>(),
      })),
      sinceIso,
    ).filter((o) => (min === null || o.baseAmount >= min) && (max === null || o.baseAmount <= max));
  }

  /**
   * True while the detail page has not been read, and again while a vehicle has
   * at most a cover photo. Marking a fetch as done permanently means a parser
   * that improves later can never reach the cars collected before it, which is
   * how a gallery fix left every existing car with one picture.
   */
  needsDetail(vehicleId: string): boolean {
    const row = getRow<DetailStateRow>(this.#db.prepare(`
      SELECT v.detail_fetched_at,
             (SELECT COUNT(*) FROM photos p WHERE p.vehicle_id = v.id) AS photos,
             (v.mileage_km IS NULL OR v.first_registration IS NULL) AS bare,
             (v.detail_fetched_at IS NOT NULL
              AND v.detail_fetched_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')) AS stale
      FROM vehicles v WHERE v.id = ?
    `), vehicleId);
    if (row === undefined) return false;
    // A bare card is read again, at most once a day: some ads never state a mileage.
    return row.detail_fetched_at === null || row.photos <= 1 || (row.bare === 1 && row.stale === 1);
  }

  /**
   * The detail page fills the gaps the list page left. Attributes arrive as the
   * domain shape rather than an untyped bag, so a renamed field is a compile
   * error here instead of a column that silently stops being written.
   */
  saveDetail(vehicleId: string, attributes: VehicleDetailPatch, at: string): void {
    this.#db.prepare(`
      UPDATE vehicles SET
        description = COALESCE(?, description),
        detail_fetched_at = ?,
        power_w = COALESCE(?, power_w),
        gearbox = COALESCE(?, gearbox),
        fuel = COALESCE(?, fuel),
        seller_type = COALESCE(?, seller_type),
        seller_name = COALESCE(?, seller_name),
        mileage_km = COALESCE(?, mileage_km),
        first_registration = COALESCE(?, first_registration),
        body_style = COALESCE(?, body_style)
      WHERE id = ?
    `).run(
      attributes.description ?? null, at,
      attributes.powerW ?? null, attributes.gearbox ?? null, attributes.fuel ?? null,
      attributes.sellerType ?? null, attributes.sellerName ?? null,
      attributes.mileageKm ?? null, attributes.firstRegistration ?? null,
      attributes.bodyStyle ?? null, vehicleId,
    );
    // The page belongs to the advert that was just read: the one of this car seen last.
    this.#db.prepare(`
      UPDATE listing_facts SET
        power_w = COALESCE(?, power_w), gearbox = COALESCE(?, gearbox), seller_type = COALESCE(?, seller_type),
        seller_name = COALESCE(?, seller_name), mileage_km = COALESCE(?, mileage_km),
        first_registration = COALESCE(?, first_registration)
      WHERE listing_id = (SELECT id FROM listings WHERE vehicle_id = ? ORDER BY last_seen_at DESC, id LIMIT 1)
    `).run(
      attributes.powerW ?? null, attributes.gearbox ?? null, attributes.sellerType ?? null,
      attributes.sellerName ?? null, attributes.mileageKm ?? null, attributes.firstRegistration ?? null, vehicleId,
    );
    this.#reassess(vehicleId);
  }

  priceHistory(vehicleId: string): PriceSnapshot[] {
    return allRows<SnapshotRow>(this.#db.prepare(SNAPSHOTS_BY_VEHICLE), vehicleId).map(toSnapshot);
  }

  /**
   * Identity resolution. The coarse key narrows candidates cheaply; matchScore
   * decides, so a dealer cross-posting one car never becomes three vehicles.
   */
  resolve(
    raw: RawListing,
    adapter: SourceAdapter,
    imageHash: string | null,
    now: string,
    market: Market,
  ): ResolvedVehicle {
    // An advert already seen on this source is the same car by definition. Fuzzy
    // matching only ever runs for adverts this source has not reported before,
    // which keeps a photo-less private listing from churning a new vehicle row
    // (and a fresh price history) on every pass.
    const known = getRow<ListingOwnerRow>(this.#db.prepare(
      "SELECT vehicle_id FROM listings WHERE source_id = ? AND source_listing_id = ?",
    ), adapter.id, raw.sourceListingId);
    if (known !== undefined) {
      const current = this.#require(known.vehicle_id);
      this.#fillGaps(current, raw.attributes, raw, now);
      return { vehicle: toVehicle(this.#require(known.vehicle_id)), created: false };
    }

    const a = raw.attributes;
    const { make, model, variant } = settledName(raw);
    const key = identityKey({
      make, model,
      firstRegistration: a.firstRegistration ?? null,
      mileageKm: a.mileageKm ?? null,
      market: a.market ?? market,
      sellerName: a.sellerName ?? null,
    });

    const incoming: MatchInput = {
      make, model,
      firstRegistration: a.firstRegistration ?? null,
      mileageKm: a.mileageKm ?? null,
      market: a.market ?? market,
      sellerName: a.sellerName ?? null,
      priceBase: raw.price,
      imageHash,
      powerW: a.powerW ?? null,
      gearbox: a.gearbox ?? null,
      title: raw.title,
      city: a.city ?? null,
      postalCode: a.postalCode ?? null,
      sellerType: a.sellerType ?? null,
      titles: a.variant === undefined || a.variant === null ? [raw.title] : [raw.title, a.variant],
    };

    const mileage = a.mileageKm ?? null;
    const candidates = allRows<CandidateRow>(this.#db.prepare(`
      SELECT ${CANDIDATE_COLUMNS}
      FROM vehicles v
      WHERE ${NOT_WANTED} AND (v.identity_key = ?
         OR (v.image_hash IS NOT NULL AND v.image_hash = ?)
         -- Same make and a mileage within the duplicate tolerance: cheap to look
         -- up, and the only way two portals that name the model differently, or
         -- round the odometer differently, ever meet.
         OR (? IS NOT NULL AND v.mileage_km BETWEEN ? AND ? AND lower(v.make) = lower(?))
         -- A re-posted advert keeps its town but not its price or odometer, and a
         -- sparse card keeps nothing else.
         OR (? IS NOT NULL AND v.city = ? AND lower(v.make) = lower(?))
         OR (? IS NOT NULL AND v.postal_code = ? AND lower(v.make) = lower(?))
         -- A card with no place and no mileage can only be told by its price and its words.
         OR (? >= ${PLACEHOLDER_PRICE_BELOW_EUR} AND lower(v.make) = lower(?) AND (
           SELECT ps.base_amount FROM price_snapshots ps
           WHERE ps.vehicle_id = v.id ORDER BY ps.observed_at DESC LIMIT 1) = ?))
    `), key, imageHash, mileage, mileage === null ? null : mileage - ATTRIBUTE_MILEAGE_KM,
      mileage === null ? null : mileage + ATTRIBUTE_MILEAGE_KM, make,
      a.city ?? null, a.city ?? null, make, a.postalCode ?? null, a.postalCode ?? null, make,
      raw.price, make, raw.price);

    let best: { row: CandidateRow; rank: number } | null = null;
    for (const c of candidates) {
      const rank = matchRank(incoming, toMatchInput(c, a.market ?? market, raw.price));
      if (rank !== null && (best === null || rank > best.rank)) best = { row: c, rank };
    }
    if (best !== null) {
      this.#fillGaps(best.row, a, raw, now);
      return { vehicle: toVehicle(this.#require(best.row.id)), created: false };
    }

    const id = randomUUID();
    this.#db.prepare(`
      INSERT INTO vehicles (
        id, make, model, variant, body_style, first_registration, mileage_km, power_w,
        fuel, gearbox, seller_type, seller_name, market, postal_code, city, damaged,
        identity_key, image_hash, description, first_listed_at, first_seen_at, last_seen_at, delisted_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)
    `).run(
      id, make, model, variant, a.bodyStyle ?? null, a.firstRegistration ?? null,
      a.mileageKm ?? null, a.powerW ?? null, a.fuel ?? null, a.gearbox ?? null,
      a.sellerType ?? null, a.sellerName ?? null, a.market ?? market, a.postalCode ?? null,
      a.city ?? null, a.damaged === undefined || a.damaged === null ? null : a.damaged ? 1 : 0,
      key, imageHash, a.description ?? null, a.firstListedAt ?? null, now, now,
    );

    this.#recordPhotoUrls(id, raw.photoUrls);
    return { vehicle: toVehicle(this.#require(id)), created: true };
  }

  upsertListing(
    vehicleId: string,
    raw: RawListing,
    adapter: SourceAdapter,
    now: string,
    searchId?: string,
    market?: Market,
  ): void {
    this.#db.prepare(`
      INSERT INTO listings (id, vehicle_id, source_id, source_listing_id, url, title, first_seen_at, last_seen_at)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT (source_id, source_listing_id)
      DO UPDATE SET
        last_seen_at = excluded.last_seen_at,
        delisted_at = NULL,
        title = excluded.title
    `).run(
      randomUUID(), vehicleId, adapter.id,
      raw.sourceListingId, raw.url, raw.title, now, now,
    );
    this.#recordFacts(vehicleId, raw, adapter, now, market);
    if (searchId !== undefined) {
      this.#db.prepare(`
        INSERT INTO listing_searches (listing_id, search_id)
        SELECT id, ? FROM listings WHERE source_id = ? AND source_listing_id = ?
        ON CONFLICT (listing_id, search_id) DO UPDATE SET missed_at = NULL
      `).run(searchId, adapter.id, raw.sourceListingId);
    }
    this.#reassess(vehicleId);
  }

  /**
   * What this advert itself states, kept apart from what its car has gathered
   * from all its adverts. A value the advert does not state stays as it was, so
   * a list page read after a detail page does not forget what the detail page said.
   */
  #recordFacts(vehicleId: string, raw: RawListing, adapter: SourceAdapter, now: string, market?: Market): void {
    const a = raw.attributes;
    const { make, model, variant } = settledName(raw);
    const stands = a.market ?? market ?? toMarket(this.#require(vehicleId).market);
    this.#db.prepare(`
      INSERT INTO listing_facts (
        listing_id, make, model, variant, first_registration, mileage_km, power_w, gearbox,
        seller_type, seller_name, market, postal_code, city, inherited, updated_at
      )
      SELECT id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ? FROM listings WHERE source_id = ? AND source_listing_id = ?
      ON CONFLICT (listing_id) DO UPDATE SET
        make = excluded.make, model = excluded.model,
        variant = COALESCE(excluded.variant, CASE WHEN inherited = 1 THEN NULL ELSE variant END),
        first_registration = COALESCE(excluded.first_registration, CASE WHEN inherited = 1 THEN NULL ELSE first_registration END),
        mileage_km = COALESCE(excluded.mileage_km, CASE WHEN inherited = 1 THEN NULL ELSE mileage_km END),
        power_w = COALESCE(excluded.power_w, CASE WHEN inherited = 1 THEN NULL ELSE power_w END),
        gearbox = COALESCE(excluded.gearbox, CASE WHEN inherited = 1 THEN NULL ELSE gearbox END),
        seller_type = COALESCE(excluded.seller_type, CASE WHEN inherited = 1 THEN NULL ELSE seller_type END),
        seller_name = COALESCE(excluded.seller_name, CASE WHEN inherited = 1 THEN NULL ELSE seller_name END),
        market = excluded.market,
        postal_code = COALESCE(excluded.postal_code, CASE WHEN inherited = 1 THEN NULL ELSE postal_code END),
        city = COALESCE(excluded.city, CASE WHEN inherited = 1 THEN NULL ELSE city END),
        inherited = 0, updated_at = excluded.updated_at
    `).run(
      make, model, variant, a.firstRegistration ?? null, a.mileageKm ?? null, a.powerW ?? null, a.gearbox ?? null,
      a.sellerType ?? null, a.sellerName ?? null, stands ?? adapter.markets[0] ?? "DE", a.postalCode ?? null, a.city ?? null,
      now, adapter.id, raw.sourceListingId,
    );
  }

  /**
   * A price is stored when it changes, plus one row that says when it was last
   * confirmed. A car seen every three hours for two months at one price is two
   * rows, not five hundred, and the history chart still reaches the last sighting.
   */
  recordPrice(s: PriceSnapshot): void {
    if (s.sourceListingId !== undefined) {
      const own = getRow<OwnPriceRow>(this.#db.prepare(`
        SELECT f.price_base, f.price_at FROM listing_facts f JOIN listings l ON l.id = f.listing_id
        WHERE l.source_id = ? AND l.source_listing_id = ?
      `), s.sourceId, s.sourceListingId);
      this.#db.prepare(`
        UPDATE listing_facts SET price_base = ?, price_at = ?
        WHERE listing_id = (SELECT id FROM listings WHERE source_id = ? AND source_listing_id = ?)
      `).run(s.baseAmount, s.observedAt, s.sourceId, s.sourceListingId);
      // Two adverts of one car on one portal share one series. Each repeating its own price is
      // no change, although the series' last row is the other advert's: nothing new is written.
      const repeated = own !== undefined && own.price_at !== null && own.price_base === s.baseAmount;
      if (repeated && this.#seriesHolds(s)) {
        this.#reassess(s.vehicleId);
        return;
      }
    }
    // A card that states no price arrives as 0. It must not become the latest price
    // of a car another advert already prices: the car would drop out of the lists.
    if (s.baseAmount < PLACEHOLDER_PRICE_BELOW_EUR && this.#hasRealPrice(s.vehicleId)) {
      this.#reassess(s.vehicleId);
      return;
    }
    const [latest, before] = allRows<SnapshotRow>(this.#db.prepare(
      "SELECT * FROM price_snapshots WHERE vehicle_id = ? AND source_id = ? ORDER BY observed_at DESC LIMIT 2",
    ), s.vehicleId, s.sourceId);
    const same = (r: SnapshotRow | undefined): boolean =>
      r !== undefined && r.amount === s.amount && r.currency === s.currency;

    if (latest !== undefined && same(latest) && s.observedAt > latest.observed_at) {
      if (same(before)) {
        this.#db.prepare(`
          UPDATE price_snapshots SET observed_at = ?, base_amount = ?, rate = ?
          WHERE vehicle_id = ? AND source_id = ? AND observed_at = ?
        `).run(s.observedAt, s.baseAmount, s.rate, s.vehicleId, s.sourceId, latest.observed_at);
        this.#reassess(s.vehicleId);
        return;
      }
    }
    this.#db.prepare(`
      INSERT INTO price_snapshots (vehicle_id, observed_at, source_id, amount, currency, base_amount, rate)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
    `).run(s.vehicleId, s.observedAt, s.sourceId, s.amount, s.currency, s.baseAmount, s.rate);
    this.#reassess(s.vehicleId);
  }

  /**
   * A complete run of `searchId` says something only about the adverts that
   * search recorded before. One it no longer sees is marked as missed, and ends
   * unless a saved search still has it. A one-off search never holds an advert
   * live: it may never run again.
   *
   * An advert without a saved search's pair may never be missed, so it ends by
   * age instead.
   */
  markDelisted(
    sourceId: string,
    searchId: string,
    seenIds: readonly string[],
    now: string,
    runStartedAt: string,
    market: Market | null = null,
  ): number {
    const placeholders = seenIds.map(() => "?").join(",") || "''";
    // Only the adverts of the country that was read: the others were not looked for.
    const inMarket = "(? IS NULL OR EXISTS (SELECT 1 FROM vehicles m WHERE m.id = vehicle_id AND m.market = ?))";
    this.#db.prepare(`
      UPDATE listing_searches SET missed_at = ?
      WHERE search_id = ? AND listing_id IN (
        SELECT id FROM listings WHERE source_id = ? AND ${inMarket} AND source_listing_id NOT IN (${placeholders})
      )
    `).run(now, searchId, sourceId, market, market, ...seenIds);

    const listings = changed(this.#db.prepare(`
      UPDATE listings SET delisted_at = ?
      WHERE source_id = ? AND delisted_at IS NULL AND ${inMarket}
        AND EXISTS (
          SELECT 1 FROM listing_searches p
          WHERE p.listing_id = listings.id AND p.search_id = ? AND p.missed_at IS NOT NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM listing_searches p JOIN searches s ON s.id = p.search_id
          WHERE p.listing_id = listings.id AND p.missed_at IS NULL
        )
    `).run(now, sourceId, market, market, searchId));

    const untracked = changed(this.#db.prepare(`
      UPDATE listings SET delisted_at = ?
      WHERE source_id = ? AND delisted_at IS NULL AND ${inMarket} AND last_seen_at < ?
        AND source_listing_id NOT IN (${placeholders})
        AND NOT EXISTS (
          SELECT 1 FROM listing_searches p JOIN searches s ON s.id = p.search_id
          WHERE p.listing_id = listings.id
        )
    `).run(now, sourceId, market, market, new Date(Date.parse(now) - UNTRACKED_ADVERT_ENDS_AFTER_MS).toISOString(), ...seenIds));

    // Scoped to vehicles this run did not touch. Sources collect concurrently,
    // so an unscoped sweep retires a car another source is still writing.
    this.#db.prepare(`
      UPDATE vehicles SET delisted_at = ?
      WHERE delisted_at IS NULL
        AND last_seen_at < ?
        AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.vehicle_id = vehicles.id AND l.delisted_at IS NULL)
    `).run(now, runStartedAt);

    return listings + untracked;
  }

  /** The adverts a search recorded on a source, in one country, that were seen at or after a time. */
  seenSince(sourceId: string, searchId: string, since: string, market: Market): string[] {
    return allRows<SeenRow>(this.#db.prepare(`
      SELECT l.source_listing_id FROM listings l
      JOIN listing_searches p ON p.listing_id = l.id AND p.search_id = ?
      JOIN vehicles v ON v.id = l.vehicle_id
      WHERE l.source_id = ? AND l.last_seen_at >= ? AND v.market = ?
    `), searchId, sourceId, since, market).map((row) => row.source_listing_id);
  }

  /**
   * The end-of-job pass. Kept under its old name for its callers: it returns how
   * many cars were folded into another.
   */
  consolidate(): number {
    return this.regroup().merged;
  }

  /**
   * Works out which adverts are one car from what each advert itself states,
   * and makes the stored cars agree with that. Nothing here reads what a car has
   * gathered from its adverts, so the outcome does not depend on the order in
   * which adverts arrived, and a merge a rule no longer supports comes apart.
   *
   * A group keeps the car that holds its oldest advert, lowest rowid first: the
   * webhook watermark and the public cursor ride on rowid, so folding an old car
   * into a newer row would announce it a second time. Hidden cars and buyers'
   * adverts take no part. An advert whose facts were inherited from its car when
   * the facts table was introduced stays with that car until it is seen again.
   */
  regroup(): { merged: number; split: number } {
    const adverts = allRows<AdvertRow>(this.#db.prepare(`
      SELECT l.id AS advert_id, l.vehicle_id, v.rowid AS seq, l.title, l.first_seen_at, l.source_id,
             COALESCE(l.image_hash, v.image_hash) AS image_hash,
             f.make, f.model, f.variant, f.first_registration, f.mileage_km, f.power_w, f.gearbox,
             f.seller_type, f.seller_name, f.market, f.postal_code, f.city, f.inherited,
             -- An advert whose own price was never recorded is priced as its car's portal series is.
             COALESCE(CASE WHEN f.price_at IS NOT NULL THEN f.price_base END, (
               SELECT ps.base_amount FROM price_snapshots ps
               WHERE ps.vehicle_id = l.vehicle_id AND ps.source_id = l.source_id
               ORDER BY ps.observed_at DESC LIMIT 1), 0) AS price_base
      FROM listing_facts f JOIN listings l ON l.id = f.listing_id JOIN vehicles v ON v.id = l.vehicle_id
      WHERE ${HIDDEN_EXCLUDED} AND ${NOT_WANTED}
      -- Adverts first seen at the same instant are ordered by what they are, never by a random id,
      -- so the same adverts always leave the same one on the original car.
      ORDER BY l.first_seen_at, l.source_id, l.source_listing_id
    `));

    const parent = new Map<string, string>();
    const find = (id: string): string => {
      const up = parent.get(id);
      if (up === undefined || up === id) return id;
      const root = find(up);
      parent.set(id, root);
      return root;
    };
    const join = (a: string, b: string): void => { parent.set(find(b), find(a)); };

    const items = adverts.flatMap((row) => {
      const market = toMarket(row.market);
      return market === null ? [] : [{ row, input: advertInput(row, market) }];
    });
    type Item = (typeof items)[number];
    const meet = (a: Item, b: Item): void => {
      if (find(a.row.advert_id) !== find(b.row.advert_id) && isSameVehicle(a.input, b.input)) {
        join(a.row.advert_id, b.row.advert_id);
      }
    };
    const everyPair = (group: readonly Item[]): void => {
      for (const [i, a] of group.entries()) for (const b of group.slice(i + 1)) meet(a, b);
    };
    const groupBy = (list: readonly Item[], key: (item: Item) => string | null): Item[][] => {
      const groups = new Map<string, Item[]>();
      for (const item of list) {
        const k = key(item);
        if (k !== null) groups.set(k, [...(groups.get(k) ?? []), item]);
      }
      return [...groups.values()];
    };

    // What the facts cannot judge stays where it is: an inherited row holds its car's figures.
    const byVehicle = groupBy(items, (x) => x.row.vehicle_id);
    for (const mates of byVehicle) {
      const anchor = mates[0];
      if (anchor === undefined) continue;
      for (const mate of mates) if (mate.row.inherited === 1) join(anchor.row.advert_id, mate.row.advert_id);
    }

    // Only adverts close enough for some rule to apply are compared: by odometer,
    // by town, by price and by picture, each within one make.
    for (const sameMake of groupBy(items, (x) => normaliseName(x.row.make))) {
      const driven = sameMake
        .filter((x) => x.row.mileage_km !== null)
        .sort((x, y) => (x.row.mileage_km ?? 0) - (y.row.mileage_km ?? 0));
      for (const [i, a] of driven.entries()) {
        for (const b of driven.slice(i + 1)) {
          const high = b.row.mileage_km ?? 0;
          if (high - (a.row.mileage_km ?? 0) > Math.max(high * PLACE_MILEAGE_SHARE, ATTRIBUTE_MILEAGE_KM)) break;
          meet(a, b);
        }
      }
      for (const group of groupBy(sameMake, (x) => x.row.postal_code)) everyPair(group);
      for (const group of groupBy(sameMake, (x) => (x.row.city === null ? null : x.row.city.toLowerCase()))) everyPair(group);
      for (const group of groupBy(sameMake, (x) => (x.row.price_base < PLACEHOLDER_PRICE_BELOW_EUR ? null : String(x.row.price_base)))) everyPair(group);
      for (const group of groupBy(sameMake, (x) => x.row.image_hash)) everyPair(group);
    }

    const groups = groupBy(items, (x) => find(x.row.advert_id));
    // A car belongs to the group of its oldest advert.
    const ownerOf = new Map<string, string>();
    for (const mates of byVehicle) {
      const first = mates[0];
      if (first !== undefined) ownerOf.set(first.row.vehicle_id, find(first.row.advert_id));
    }

    let merged = 0;
    const targets = new Map<string, string | null>();
    for (const group of groups) {
      const root = find(group[0]?.row.advert_id ?? "");
      const owned = [...new Map(group
        .filter((x) => ownerOf.get(x.row.vehicle_id) === root)
        .map((x) => [x.row.vehicle_id, x.row.seq] as const))]
        .sort((x, y) => x[1] - y[1]);
      const [keep, ...rest] = owned;
      targets.set(root, keep?.[0] ?? null);
      if (keep === undefined) continue;
      for (const [drop] of rest) {
        this.mergeInto(keep[0], drop);
        merged += 1;
      }
    }

    // Adverts that sit on a car of another group leave it, into their own group's car or a new one.
    let split = 0;
    const touched = new Set<string>();
    for (const group of groups) {
      const root = find(group[0]?.row.advert_id ?? "");
      let target = targets.get(root) ?? null;
      let moved = false;
      for (const { row } of group) {
        const current = getRow<ListingOwnerRow>(
          this.#db.prepare("SELECT vehicle_id FROM listings WHERE id = ?"), row.advert_id,
        )?.vehicle_id;
        if (current === undefined || current === target) continue;
        target ??= this.#carFor(row, current);
        this.#moveAdvert(row, current, target);
        touched.add(current).add(target);
        moved = true;
      }
      if (moved) split += 1;
    }
    for (const id of touched) this.#refresh(id);
    return { merged, split };
  }

  /** A new car for an advert that leaves the car it was wrongly on, taking what only the car knew. */
  #carFor(advert: AdvertRow, fromVehicleId: string): string {
    const from = this.#require(fromVehicleId);
    const id = randomUUID();
    this.#db.prepare(`
      INSERT INTO vehicles (
        id, make, model, variant, body_style, first_registration, mileage_km, power_w,
        fuel, gearbox, seller_type, seller_name, market, postal_code, city, damaged,
        identity_key, image_hash, description, first_listed_at, first_seen_at, last_seen_at, delisted_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,?,?,NULL)
    `).run(
      id, advert.make, advert.model, advert.variant, from.body_style, advert.first_registration,
      advert.mileage_km, advert.power_w, from.fuel, advert.gearbox, advert.seller_type, advert.seller_name,
      advert.market, advert.postal_code, advert.city, from.damaged, from.identity_key, advert.image_hash,
      advert.first_seen_at, advert.first_seen_at,
    );
    return id;
  }

  /**
   * Moves one advert to another car with the prices it reported. Prices are kept
   * per car and portal, so when the old car keeps another advert of that portal
   * only the advert's own latest price goes with it.
   */
  #moveAdvert(advert: AdvertRow, fromId: string, toId: string): void {
    transaction(this.#db, () => {
      this.#db.prepare("UPDATE listings SET vehicle_id = ? WHERE id = ?").run(toId, advert.advert_id);
      const stays = getRow<CountRow>(this.#db.prepare(
        "SELECT COUNT(*) AS n FROM listings WHERE vehicle_id = ? AND source_id = ?",
      ), fromId, advert.source_id)?.n ?? 0;
      const series = allRows<SnapshotRow>(this.#db.prepare(
        "SELECT * FROM price_snapshots WHERE vehicle_id = ? AND source_id = ? ORDER BY observed_at",
      ), fromId, advert.source_id);
      const own = stays === 0 ? series : series.filter((r) => r.base_amount === advert.price_base).slice(-1);
      this.#placeSnapshots(toId, own, 1);
      if (stays === 0) {
        this.#db.prepare("DELETE FROM price_snapshots WHERE vehicle_id = ? AND source_id = ?").run(fromId, advert.source_id);
      }
    });
  }

  /** After adverts came or went: what the car says is what its adverts say, the fresher one first. */
  #refresh(vehicleId: string): void {
    const span = getRow<SpanStateRow>(this.#db.prepare(`
      SELECT MIN(first_seen_at) AS first_at, MAX(last_seen_at) AS last_at,
             SUM(CASE WHEN delisted_at IS NULL THEN 1 ELSE 0 END) AS live, MAX(delisted_at) AS ended_at,
             COUNT(*) AS adverts
      FROM listings WHERE vehicle_id = ?
    `), vehicleId);
    if (span === undefined || span.adverts === 0 || span.first_at === null || span.last_at === null) {
      this.#db.prepare("DELETE FROM vehicles WHERE id = ? AND NOT EXISTS (SELECT 1 FROM listings WHERE vehicle_id = ?)").run(vehicleId, vehicleId);
      return;
    }
    this.#db.prepare("UPDATE vehicles SET first_seen_at = ?, last_seen_at = ?, delisted_at = ? WHERE id = ?")
      .run(span.first_at, span.last_at, (span.live ?? 0) > 0 ? null : span.ended_at, vehicleId);

    const facts = allRows<FactRow>(this.#db.prepare(`
      SELECT f.* FROM listing_facts f JOIN listings l ON l.id = f.listing_id
      WHERE l.vehicle_id = ? ORDER BY (l.delisted_at IS NULL) DESC, l.last_seen_at DESC, l.id
    `), vehicleId);
    const fresh = facts[0];
    // Inherited rows are the car's own columns handed back: nothing to learn from them.
    if (fresh !== undefined && facts.every((f) => f.inherited === 0)) {
      const first = <K extends keyof FactRow>(key: K): FactRow[K] | null =>
        facts.find((f) => f[key] !== null)?.[key] ?? null;
      const registration = facts
        .map((f) => f.first_registration)
        .filter((r): r is string => r !== null && r.startsWith((first("first_registration") ?? "").slice(0, 4)))
        .sort((x, y) => y.length - x.length)[0] ?? null;
      const market = toMarket(fresh.market);
      this.#db.prepare(`
        UPDATE vehicles SET make = ?, model = ?, variant = ?, first_registration = ?, mileage_km = ?, power_w = ?,
          gearbox = ?, seller_type = ?, seller_name = ?, postal_code = ?, city = ?, identity_key = ?
        WHERE id = ?
      `).run(
        fresh.make, fresh.model, first("variant"), registration, first("mileage_km"), first("power_w"),
        first("gearbox"), first("seller_type"), first("seller_name"), first("postal_code"), first("city"),
        identityKey({
          make: fresh.make, model: fresh.model, firstRegistration: registration, mileageKm: first("mileage_km"),
          market: market ?? "DE", sellerName: first("seller_name"),
        }),
        vehicleId,
      );
    }
    this.#reassess(vehicleId);
  }

  /**
   * Moves every advert and price of `dropId` onto `keepId`, then removes `dropId`.
   * The survivor is the row the caller names (the lower rowid), but each fact
   * comes from the fresher of the two cars: after a re-post the old advert's
   * odometer and registration are the stale ones.
   */
  mergeInto(keepId: string, dropId: string): void {
    transaction(this.#db, () => {
      const keep = this.#require(keepId);
      const drop = this.#require(dropId);
      const dropFresher = isFresher(drop, keep);
      const [fresh, stale] = dropFresher ? [drop, keep] : [keep, drop];

      this.#db.prepare("UPDATE listings SET vehicle_id = ? WHERE vehicle_id = ?").run(keepId, dropId);
      this.#moveSnapshots(keepId, dropId, dropFresher);
      const mine = this.#photoRows(keepId);
      const theirs = this.#photoRows(dropId);
      const files = (rows: readonly PhotoRow[]): number => rows.filter((p) => p.local_path !== null).length;
      const takePhotos = (files(theirs) - files(mine) || theirs.length - mine.length) > 0;
      if (takePhotos) {
        this.#db.prepare("DELETE FROM photos WHERE vehicle_id = ?").run(keepId);
        this.#db.prepare("UPDATE photos SET vehicle_id = ? WHERE vehicle_id = ?").run(keepId, dropId);
      }

      const pick = <T>(f: T | null, o: T | null): T | null => f ?? o;
      // A bare year and a full month are one fact at two precisions: the precise one wins.
      const registration = (fresh.first_registration ?? "").length >= (stale.first_registration ?? "").length
        ? pick(fresh.first_registration, stale.first_registration)
        : stale.first_registration;
      const earliest = (x: string | null, y: string | null): string | null =>
        x === null ? y : y === null ? x : x < y ? x : y;

      this.#db.prepare(`
        UPDATE vehicles SET
          first_registration = ?, variant = ?, body_style = ?, mileage_km = ?, power_w = ?,
          fuel = ?, gearbox = ?, seller_type = ?, seller_name = ?, postal_code = ?, city = ?,
          damaged = ?, description = ?, image_hash = ?, detail_fetched_at = ?,
          first_listed_at = ?, first_seen_at = ?, last_seen_at = ?, delisted_at = ?
        WHERE id = ?
      `).run(
        registration, pick(fresh.variant, stale.variant), pick(fresh.body_style, stale.body_style),
        pick(fresh.mileage_km, stale.mileage_km), pick(fresh.power_w, stale.power_w),
        pick(fresh.fuel, stale.fuel), pick(fresh.gearbox, stale.gearbox),
        pick(fresh.seller_type, stale.seller_type), pick(fresh.seller_name, stale.seller_name),
        pick(fresh.postal_code, stale.postal_code), pick(fresh.city, stale.city),
        pick(fresh.damaged, stale.damaged), pick(fresh.description, stale.description),
        takePhotos ? drop.image_hash : keep.image_hash ?? drop.image_hash,
        pick(fresh.detail_fetched_at, stale.detail_fetched_at),
        earliest(keep.first_listed_at, drop.first_listed_at),
        earliest(keep.first_seen_at, drop.first_seen_at) ?? keep.first_seen_at,
        keep.last_seen_at > drop.last_seen_at ? keep.last_seen_at : drop.last_seen_at,
        // For sale while either advert is.
        keep.delisted_at === null || drop.delisted_at === null ? null
          : keep.delisted_at > drop.delisted_at ? keep.delisted_at : drop.delisted_at,
        keepId,
      );

      this.#db.prepare("DELETE FROM vehicles WHERE id = ?").run(dropId);
    });
  }

  /**
   * A snapshot is keyed by vehicle, instant and source. Two adverts of one car
   * from one portal, seen in the same run, share all three, and ignoring the
   * moved row lost a real price (25990 EUR of a live advert). A clashing row is
   * placed a millisecond away instead: after the other when the moved car is
   * fresher, before it otherwise, so the latest price stays the fresher advert's.
   */
  #moveSnapshots(keepId: string, dropId: string, dropFresher: boolean): void {
    const moved = allRows<SnapshotRow>(this.#db.prepare(
      "SELECT * FROM price_snapshots WHERE vehicle_id = ? ORDER BY observed_at",
    ), dropId);
    // Placeholder prices (0 for a card without a price) stay behind when any real price exists.
    const real = this.#hasRealPrice(keepId) || moved.some((r) => r.base_amount >= PLACEHOLDER_PRICE_BELOW_EUR);
    const rows = real ? moved.filter((r) => r.base_amount >= PLACEHOLDER_PRICE_BELOW_EUR) : moved;
    this.#placeSnapshots(keepId, rows, dropFresher ? 1 : -1);
  }

  /** Whether the car's series of this portal already has this amount, and more than one amount in it. */
  #seriesHolds(s: PriceSnapshot): boolean {
    const row = getRow<SeriesRow>(this.#db.prepare(`
      SELECT COUNT(DISTINCT amount) AS amounts, SUM(CASE WHEN amount = ? AND currency = ? THEN 1 ELSE 0 END) AS same
      FROM price_snapshots WHERE vehicle_id = ? AND source_id = ?
    `), s.amount, s.currency, s.vehicleId, s.sourceId);
    return row !== undefined && row.amounts > 1 && (row.same ?? 0) > 0;
  }

  #hasRealPrice(vehicleId: string): boolean {
    const row = getRow<CountRow>(this.#db.prepare(
      "SELECT COUNT(*) AS n FROM price_snapshots WHERE vehicle_id = ? AND base_amount >= ?",
    ), vehicleId, PLACEHOLDER_PRICE_BELOW_EUR);
    return (row?.n ?? 0) > 0;
  }

  #placeSnapshots(targetId: string, rows: readonly SnapshotRow[], step: 1 | -1): void {
    const taken = this.#db.prepare(
      "SELECT 1 AS x FROM price_snapshots WHERE vehicle_id = ? AND observed_at = ? AND source_id = ?",
    );
    const insert = this.#db.prepare(`
      INSERT INTO price_snapshots (vehicle_id, observed_at, source_id, amount, currency, base_amount, rate)
      VALUES (?,?,?,?,?,?,?)
    `);
    for (const r of rows) {
      let at = Date.parse(r.observed_at);
      let iso = r.observed_at;
      while (getRow<SqlRow>(taken, targetId, iso, r.source_id) !== undefined) {
        at += step;
        iso = new Date(at).toISOString();
      }
      insert.run(targetId, iso, r.source_id, r.amount, r.currency, r.base_amount, r.rate);
    }
  }

  /**
   * Moves one advert, with the prices it alone reported, onto the car that holds
   * another advert. For an advert a merge put on the wrong car. False when either
   * advert is unknown or both already sit on one car. The prices are those of the
   * advert's source, in its lifetime, at `amount`: the wrong car's own prices of
   * that source stay.
   */
  moveListing(
    advert: { sourceId: string; listingId: string },
    into: { sourceId: string; listingId: string },
    amount: number,
  ): boolean {
    const find = this.#db.prepare("SELECT * FROM listings WHERE source_id = ? AND source_listing_id = ?");
    return transaction(this.#db, () => {
      const moved = getRow<ListingRow>(find, advert.sourceId, advert.listingId);
      const target = getRow<ListingRow>(find, into.sourceId, into.listingId);
      if (moved === undefined || target === undefined || moved.vehicle_id === target.vehicle_id) return false;

      const prices = allRows<SnapshotRow>(this.#db.prepare(`
        SELECT * FROM price_snapshots
        WHERE vehicle_id = ? AND source_id = ? AND amount = ? AND observed_at >= ? AND observed_at <= ?
        ORDER BY observed_at
      `), moved.vehicle_id, moved.source_id, amount, moved.first_seen_at, moved.last_seen_at);

      this.#db.prepare("UPDATE listings SET vehicle_id = ?, image_hash = NULL WHERE id = ?").run(target.vehicle_id, moved.id);
      this.#placeSnapshots(target.vehicle_id, prices, 1);
      const remove = this.#db.prepare(
        "DELETE FROM price_snapshots WHERE vehicle_id = ? AND source_id = ? AND observed_at = ?",
      );
      for (const r of prices) remove.run(moved.vehicle_id, r.source_id, r.observed_at);
      this.#reassess(moved.vehicle_id);
      this.#reassess(target.vehicle_id);
      return true;
    });
  }

  /** Points photo rows without a file at the file on disk for that position. Returns how many. */
  relinkPhotos(vehicleId: string, files: ReadonlyMap<number, string>): number {
    const update = this.#db.prepare(
      "UPDATE photos SET local_path = ? WHERE vehicle_id = ? AND position = ? AND local_path IS NULL",
    );
    let linked = 0;
    for (const [position, path] of files) linked += changed(update.run(path, vehicleId, position));
    return linked;
  }

  /**
   * Keeps, per vehicle and source, the first and the last snapshot of every run of
   * one price, and deletes what lies between. The same state `recordPrice` keeps
   * from now on. Returns the number deleted.
   */
  compactSnapshots(): number {
    return transaction(this.#db, () => {
      const rows = allRows<SnapshotRow>(this.#db.prepare(
        "SELECT * FROM price_snapshots ORDER BY vehicle_id, source_id, observed_at",
      ));
      const remove = this.#db.prepare(
        "DELETE FROM price_snapshots WHERE vehicle_id = ? AND source_id = ? AND observed_at = ?",
      );
      let deleted = 0;
      for (const [i, r] of rows.entries()) {
        const same = (x: SnapshotRow | undefined): boolean =>
          x !== undefined && x.vehicle_id === r.vehicle_id && x.source_id === r.source_id
          && x.amount === r.amount && x.currency === r.currency;
        if (same(rows[i - 1]) && same(rows[i + 1])) {
          remove.run(r.vehicle_id, r.source_id, r.observed_at);
          deleted += 1;
        }
      }
      return deleted;
    });
  }

  /**
   * Gives a car the make and model its title names when the stored make is not a
   * make. A title that starts with a year ("1999 Nissan Skyline R34") once made
   * the make "1999". Returns how many cars changed.
   */
  reinferNames(): number {
    const rows = allRows<NameRow>(this.#db.prepare(`
      SELECT v.id, v.make, v.model, v.first_registration, v.mileage_km, v.market,
        (SELECT l.title FROM listings l WHERE l.vehicle_id = v.id ORDER BY l.first_seen_at LIMIT 1) AS title
      FROM vehicles v
    `));
    let renamed = 0;
    for (const r of rows) {
      if (r.title === null || isKnownMake(r.make)) continue;
      const guess = splitMakeModel({ ...EMPTY_CRITERIA, text: r.title });
      const market = toMarket(r.market);
      if (guess.make === null || guess.model === null || market === null) continue;
      const make = displayName(guess.make);
      const model = displayName(guess.model);
      const key = identityKey({
        make, model, firstRegistration: r.first_registration, mileageKm: r.mileage_km, market, sellerName: null,
      });
      this.#db.prepare("UPDATE vehicles SET make = ?, model = ?, identity_key = ? WHERE id = ?")
        .run(make, model, key, r.id);
      // The adverts were named the same wrong way, and they are what the grouping reads.
      this.#db.prepare(
        "UPDATE listing_facts SET make = ?, model = ? WHERE listing_id IN (SELECT id FROM listings WHERE vehicle_id = ?)",
      ).run(make, model, r.id);
      renamed += 1;
    }
    return renamed;
  }

  /**
   * Forgets an image hash that many cars share. A hash is evidence only when a
   * car or two have it; one that every card of a portal carries says nothing.
   * Returns how many cars lost theirs.
   */
  clearSharedImageHashes(minCars: number): number {
    this.#db.prepare(`
      UPDATE listings SET image_hash = NULL
      WHERE image_hash IN (SELECT image_hash FROM listings WHERE image_hash IS NOT NULL
                           GROUP BY image_hash HAVING COUNT(DISTINCT vehicle_id) >= ?)
    `).run(minCars);
    return changed(this.#db.prepare(`
      UPDATE vehicles SET image_hash = NULL
      WHERE image_hash IN (SELECT image_hash FROM vehicles WHERE image_hash IS NOT NULL
                           GROUP BY image_hash HAVING COUNT(*) >= ?)
    `).run(minCars));
  }

  /** Deletes cars that no longer hold an advert, left behind when their adverts moved. */
  removeEmptyVehicles(): number {
    return changed(this.#db.prepare(
      "DELETE FROM vehicles WHERE NOT EXISTS (SELECT 1 FROM listings l WHERE l.vehicle_id = vehicles.id)",
    ).run());
  }

  /** Every vehicle id, for the maintenance tools. */
  vehicleIds(): string[] {
    return allRows<IdRow>(this.#db.prepare("SELECT id FROM vehicles ORDER BY rowid")).map((r) => r.id);
  }

  /** Row counts, for the maintenance tools to show what they changed. */
  counts(): { vehicles: number; listed: number; held: number; hidden: number; listings: number; snapshots: number; photos: number; photosOnDisk: number } {
    const row = getRow<CountsRow>(this.#db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM vehicles) AS vehicles,
        (SELECT COUNT(*) FROM vehicles WHERE hidden_at IS NULL AND held_reason IS NULL) AS listed,
        (SELECT COUNT(*) FROM vehicles WHERE held_reason IS NOT NULL) AS held,
        (SELECT COUNT(*) FROM vehicles WHERE hidden_at IS NOT NULL) AS hidden,
        (SELECT COUNT(*) FROM listings) AS listings,
        (SELECT COUNT(*) FROM price_snapshots) AS snapshots,
        (SELECT COUNT(*) FROM photos) AS photos,
        (SELECT COUNT(*) FROM photos WHERE local_path IS NOT NULL) AS photos_on_disk
    `));
    if (row === undefined) throw new Error("counts returned no row");
    return {
      vehicles: row.vehicles, listed: row.listed, held: row.held, hidden: row.hidden,
      listings: row.listings, snapshots: row.snapshots, photos: row.photos, photosOnDisk: row.photos_on_disk,
    };
  }

  /** Every sighting as one observation: how the monthly history used to be counted. */
  sightings(criteria: Criteria, sinceIso: string): { baseAmount: number; observedAt: string }[] {
    const { where, params } = buildFilter({ ...criteria, priceEur: emptyRange() }, false);
    const rows = allRows<PriceRow>(this.#db.prepare(`
      SELECT ps.vehicle_id AS id, ps.observed_at AS at, ps.base_amount AS amount
      FROM price_snapshots ps JOIN vehicles v ON v.id = ps.vehicle_id
      WHERE ${where} AND ps.observed_at >= ? AND ps.base_amount >= ?
    `), ...params, sinceIso, PLACEHOLDER_PRICE_BELOW_EUR);
    const { min, max } = criteria.priceEur;
    return rows
      .filter((r) => (min === null || r.amount >= min) && (max === null || r.amount <= max))
      .map((r) => ({ baseAmount: r.amount, observedAt: r.at }));
  }

  /**
   * Decides again, from everything known now, whether a car is held. Called after
   * every write that can change the answer, so a car whose seller fixes the
   * price is released by the next run, and one released by hand stays released.
   */
  #reassess(vehicleId: string): boolean {
    const row = getRow<HoldRow>(this.#db.prepare(`
      WITH ${carPrice("= ?")}
      SELECT v.make, v.model, v.description, v.held_reason, v.held_released_at, latest.amount AS price
      FROM vehicles v LEFT JOIN latest ON latest.vehicle_id = v.id AND latest.pick = 1
      WHERE v.id = ?
    `), vehicleId, vehicleId);
    if (row === undefined) return false;

    const listings = allRows<HoldListingRow>(this.#db.prepare(
      "SELECT title, url FROM listings WHERE vehicle_id = ?",
    ), vehicleId);
    const reason = row.held_released_at !== null ? null : holdReason({
      titles: listings.map((l) => l.title), urls: listings.map((l) => l.url),
      description: row.description, make: row.make, model: row.model, priceBase: row.price,
    });
    if (reason === row.held_reason) return false;

    this.#db.prepare("UPDATE vehicles SET held_reason = ? WHERE id = ?").run(reason, vehicleId);
    return true;
  }

  /** The backfill for cars stored before a rule existed. Returns how many changed. */
  reassessAll(): number {
    let changedCount = 0;
    for (const { id } of allRows<IdRow>(this.#db.prepare("SELECT id FROM vehicles"))) {
      if (this.#reassess(id)) changedCount += 1;
    }
    return changedCount;
  }

  /** The reader overrules the rules: this car is real, and stays listed. */
  release(id: string, now: string): boolean {
    return changed(this.#db.prepare(
      "UPDATE vehicles SET held_reason = NULL, held_released_at = ? WHERE id = ?",
    ).run(now, id)) > 0;
  }

  /** False when no such vehicle exists. Hiding twice keeps the first time. */
  hide(id: string, now: string): boolean {
    return changed(this.#db.prepare(
      "UPDATE vehicles SET hidden_at = COALESCE(hidden_at, ?) WHERE id = ?",
    ).run(now, id)) > 0;
  }

  unhide(id: string): boolean {
    return changed(this.#db.prepare(
      "UPDATE vehicles SET hidden_at = NULL WHERE id = ?",
    ).run(id)) > 0;
  }

  setImageHash(vehicleId: string, hash: string | null): void {
    this.#db.prepare("UPDATE vehicles SET image_hash = ? WHERE id = ?").run(hash, vehicleId);
  }

  galleryState(vehicleId: string, sourceId: string, sourceListingId: string): GalleryState {
    const listing = getRow<HashRow>(this.#db.prepare(
      "SELECT image_hash FROM listings WHERE source_id = ? AND source_listing_id = ?",
    ), sourceId, sourceListingId);
    return {
      listingHash: listing?.image_hash ?? null,
      galleryHash: this.#require(vehicleId).image_hash,
      soleAdvert: getRow<CountRow>(this.#db.prepare(
        "SELECT COUNT(*) AS n FROM listings WHERE vehicle_id = ?",
      ), vehicleId)?.n === 1,
      photos: this.#photoRows(vehicleId).map((p) => ({ url: p.url, localPath: p.local_path })),
    };
  }

  setListingImageHash(sourceId: string, sourceListingId: string, hash: string | null): void {
    this.#db.prepare("UPDATE listings SET image_hash = ? WHERE source_id = ? AND source_listing_id = ?")
      .run(hash, sourceId, sourceListingId);
  }

  /**
   * Replaces the whole set, but never trades a file on disk for nothing: a photo
   * without a file takes the file stored for its URL, or else leaves the stored
   * picture of its position in place.
   */
  savePhotos(vehicleId: string, photos: readonly { url: string; localPath: string | null; position: number }[]): void {
    const onDisk = this.#photoRows(vehicleId).filter((p) => p.local_path !== null);
    const incoming = new Set(photos.map((p) => p.url));
    this.#db.prepare("DELETE FROM photos WHERE vehicle_id = ?").run(vehicleId);
    const insert = this.#db.prepare(
      "INSERT INTO photos (vehicle_id, position, url, local_path, width, height) VALUES (?,?,?,?,NULL,NULL)",
    );
    for (const photo of photos) {
      const same = onDisk.find((p) => p.url === photo.url);
      const there = onDisk.find((p) => p.position === photo.position && !incoming.has(p.url));
      const old = photo.localPath === null ? same ?? there : undefined;
      insert.run(vehicleId, photo.position, old?.url ?? photo.url, old?.local_path ?? photo.localPath);
    }
  }

  #photoRows(vehicleId: string): PhotoRow[] {
    return allRows<PhotoRow>(this.#db.prepare(
      "SELECT * FROM photos WHERE vehicle_id = ? ORDER BY position",
    ), vehicleId);
  }

  /**
   * Which of the search words name a period rather than a word an advert must
   * contain. Measured per word against the cars the rest of the search returns,
   * so it works for any make and model without a list of chassis codes.
   */
  periods(criteria: Criteria, activeOnly: boolean): Period[] {
    const words = searchWords(criteria);
    if (words.length < 2) return [];

    const found: Period[] = [];
    for (const word of words) {
      const others = words.filter((w) => w !== word);
      const evidence = this.#periodEvidence(word, others, criteria, activeOnly);
      const period = evidence === null ? null : inferPeriod(evidence);
      if (period !== null) found.push(period);
    }
    return found;
  }

  #periodEvidence(
    word: string,
    others: readonly string[],
    criteria: Criteria,
    activeOnly: boolean,
  ): PeriodEvidence | null {
    const said = textClause(word);
    const clauses: string[] = ["v.first_registration IS NOT NULL", HIDDEN_EXCLUDED, HELD_EXCLUDED];
    const params: Param[] = [];

    if (activeOnly) clauses.push("v.delisted_at IS NULL");
    for (const other of others) {
      const clause = textClause(other);
      clauses.push(clause.sql);
      params.push(...clause.params);
    }

    // The word's own clause appears three times, so its parameters lead.
    const row = getRow<EvidenceRow>(this.#db.prepare(`
      SELECT
        SUM(CASE WHEN ${said.sql} THEN 1 ELSE 0 END) AS with_token,
        MIN(CASE WHEN ${said.sql} THEN ${YEAR} END) AS with_from,
        MAX(CASE WHEN ${said.sql} THEN ${YEAR} END) AS with_to,
        COUNT(*) AS total,
        MIN(${YEAR}) AS total_from,
        MAX(${YEAR}) AS total_to
      FROM vehicles v
      WHERE ${clauses.join(" AND ")}
    `), ...said.params, ...said.params, ...said.params, ...params);

    if (row === undefined) return null;
    // The years of the cars that carry the word, without the stray ones.
    const years = allRows<YearRow>(this.#db.prepare(`
      SELECT ${YEAR} AS year, COUNT(*) AS cars
      FROM vehicles v
      WHERE ${clauses.join(" AND ")} AND ${said.sql}
      GROUP BY ${YEAR}
    `), ...params, ...said.params);
    const everyYear = allRows<YearRow>(this.#db.prepare(`
      SELECT ${YEAR} AS year, COUNT(*) AS cars
      FROM vehicles v
      WHERE ${clauses.join(" AND ")}
      GROUP BY ${YEAR}
    `), ...params);
    const core = coreYears(years);
    const settled = core === null ? null : settledYears(core, years, everyYear);
    return {
      token: word.toLowerCase(),
      withToken: row.with_token ?? 0,
      withTokenFrom: settled?.from ?? row.with_from,
      withTokenTo: settled?.to ?? row.with_to,
      total: row.total,
      totalFrom: row.total_from,
      totalTo: row.total_to,
      ...(settled !== null && !settled.open ? { endContested: true } : {}),
    };
  }

  /**
   * A second advert for a car we already have.
   *
   * The first source used to be the whole truth: a later one that knew the
   * gearbox, the seller or the description contributed nothing but a timestamp,
   * so a car listed thinly on the portal we happened to read first stayed thin
   * forever. Each column is filled only where it is still empty, so a source
   * never overwrites what another already established, and two sources
   * disagreeing cannot make a row flip back and forth between runs.
   *
   * `first_registration` is the exception: "1998-08" and "1998" are the same
   * fact at different precision, so the more precise one wins.
   *
   * Price is deliberately absent. It belongs to a listing, not to the car, and
   * lives in price_snapshots per source.
   */
  #fillGaps(current: VehicleRow, a: RawListing["attributes"], raw: RawListing, now: string): void {
    const better = (a.firstRegistration ?? "").length > (current.first_registration ?? "").length
      ? a.firstRegistration ?? null
      : null;

    this.#db.prepare(`
      UPDATE vehicles SET
        last_seen_at = ?,
        delisted_at = NULL,
        first_listed_at = COALESCE(first_listed_at, ?),
        first_registration = COALESCE(?, first_registration, ?),
        variant = COALESCE(variant, ?),
        body_style = COALESCE(body_style, ?),
        mileage_km = COALESCE(mileage_km, ?),
        power_w = COALESCE(power_w, ?),
        fuel = COALESCE(fuel, ?),
        gearbox = COALESCE(gearbox, ?),
        seller_type = COALESCE(seller_type, ?),
        seller_name = COALESCE(seller_name, ?),
        postal_code = COALESCE(postal_code, ?),
        city = COALESCE(city, ?),
        damaged = COALESCE(damaged, ?),
        description = COALESCE(description, ?)
      WHERE id = ?
    `).run(
      now, a.firstListedAt ?? null,
      better, a.firstRegistration ?? null,
      this.#cleanVariant(a.variant, current),
      a.bodyStyle ?? null, a.mileageKm ?? null, a.powerW ?? null,
      a.fuel ?? null, a.gearbox ?? null, a.sellerType ?? null, a.sellerName ?? null,
      a.postalCode ?? null, a.city ?? null,
      a.damaged === undefined || a.damaged === null ? null : a.damaged ? 1 : 0,
      a.description ?? null,
      current.id,
    );

    // A source with more pictures than the one we read first is worth keeping. A
    // set that would drop a stored file waits until the collector has downloaded it.
    const longer = raw.photoUrls.length > this.#photoCount(current.id);
    if (longer && this.#photoRows(current.id).every((p) => p.local_path === null || raw.photoUrls.includes(p.url))) {
      this.#recordPhotoUrls(current.id, raw.photoUrls);
    }
  }

  #recordPhotoUrls(vehicleId: string, urls: readonly string[]): void {
    this.savePhotos(vehicleId, urls.map((url, position) => ({ url, localPath: null, position })));
  }

  #cleanVariant(variant: string | null | undefined, car: VehicleRow): string | null {
    const bare = variantWithoutName(variant, car.make, car.model);
    return bare === null ? null : displayName(bare);
  }

  #photoCount(vehicleId: string): number {
    const row = getRow<CountRow>(this.#db.prepare(
      "SELECT COUNT(*) AS n FROM photos WHERE vehicle_id = ?",
    ), vehicleId);
    return row?.n ?? 0;
  }

  /** A row the caller has just written or resolved; its absence is a broken invariant. */
  #require(id: string): VehicleRow {
    const row = getRow<VehicleRow>(this.#db.prepare(VEHICLE_BY_ID), id);
    if (row === undefined) throw new Error(`vehicle ${id} vanished mid-write`);
    return row;
  }

  #hydrate(row: VehicleRow): VehicleWithPrice {
    const snapshots = allRows<SnapshotRow>(this.#db.prepare(SNAPSHOTS_BY_VEHICLE), row.id);
    const photos: Photo[] = allRows<PhotoRow>(this.#db.prepare(
      "SELECT * FROM photos WHERE vehicle_id = ? ORDER BY position",
    ), row.id).map(toPhoto);
    const adverts: Listing[] = allRows<ListingRow>(this.#db.prepare(
      "SELECT * FROM listings WHERE vehicle_id = ? ORDER BY first_seen_at",
    ), row.id).map((l) => toListing(l, photos));

    const prices = snapshots.map(toSnapshot);
    const perSource = allRows<CarPriceRow>(this.#db.prepare(`
      WITH ${carPrice("= ?")}
      SELECT source_id, amount, at, first_at, changes FROM latest ORDER BY pick
    `), row.id);
    const price = perSource[0];
    const listings: PricedListing[] = adverts.map((l) => ({
      ...l, price: perSource.find((p) => p.source_id === l.sourceId)?.amount ?? null,
    }));
    const seenAt = (at: string | undefined): PriceSnapshot | undefined =>
      prices.find((p) => p.sourceId === price?.source_id && p.observedAt === at);
    const fallback: PriceSnapshot = {
      vehicleId: row.id, observedAt: row.first_seen_at, sourceId: UNKNOWN_SOURCE,
      amount: 0, currency: BASE_CURRENCY, baseAmount: 0, rate: 1,
    };

    const end = row.delisted_at ?? row.last_seen_at;
    return {
      ...toVehicle(row),
      currentPrice: seenAt(price?.at) ?? fallback,
      firstPrice: seenAt(price?.first_at) ?? fallback,
      priceChangeCount: price?.changes ?? 0,
      delistedAt: row.delisted_at,
      daysListed: Math.max(0, Math.floor((Date.parse(end) - Date.parse(row.first_listed_at ?? row.first_seen_at)) / DAY_MS)),
      listings,
      photos,
    };
  }
}
