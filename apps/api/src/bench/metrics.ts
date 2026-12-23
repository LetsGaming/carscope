import { existsSync, readFileSync } from "node:fs";
import { PLACEHOLDER_PRICE_BELOW_EUR, describe } from "@carscope/core";
import { asNumber, asString, isRecord } from "@carscope/collector";
import type { ReplayResult } from "./replay.ts";
import type { UniverseAdvert } from "./universe.ts";

export const MATCH = { yes: "yes", no: "no", held: "held" } as const;
export type Match = (typeof MATCH)[keyof typeof MATCH];

/** What a person decided about one advert. */
export interface Label {
  /** Whether the search should list it; "held" is a buyer's advert or a placeholder price. */
  readonly matches: Match;
  /** Shared by every advert of one physical car. */
  readonly car: string;
  /** Still online at the last recorded round. */
  readonly live: boolean;
  /** Stated only for an advert that no parser could read, so the true statistics still count it. */
  readonly price: number | null;
  /** The recording round that first showed the advert. A replay of an earlier round is not asked for it. */
  readonly since: string;
  /** The round that found the advert gone, when `live` is false. Earlier rounds saw it for sale. */
  readonly gone: string | null;
}

export const FIRST_ROUND = "r1";

/** The answer key as far as a round can know it: adverts first shown by a later round are left out. */
export const truthUpTo = (truth: Truth, round: string): Truth =>
  new Map([...truth]
    .filter(([, label]) => label.since <= round)
    .map(([key, label]) => [key, label.gone !== null && label.gone > round ? { ...label, live: true } : label] as const));

export type Truth = ReadonlyMap<string, Label>;

const toMatch = (value: string | null): Match | null =>
  value === MATCH.yes || value === MATCH.no || value === MATCH.held ? value : null;

export function readTruth(path: string): Truth | null {
  if (!existsSync(path)) return null;
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  const adverts = isRecord(parsed) ? parsed["adverts"] : null;
  if (!isRecord(adverts)) return null;
  const truth = new Map<string, Label>();
  for (const [key, entry] of Object.entries(adverts)) {
    if (!isRecord(entry)) continue;
    const matches = toMatch(asString(entry["matches"]));
    const car = asString(entry["car"]);
    if (matches === null || car === null) continue;
    truth.set(key, {
      matches, car, live: entry["live"] !== false, price: asNumber(entry["price"]),
      since: asString(entry["since"]) ?? FIRST_ROUND,
      gone: asString(entry["gone"]),
    });
  }
  return truth;
}

export interface Figure {
  readonly truth: number;
  readonly got: number;
}

export interface Score {
  /** Adverts the search should list. */
  readonly wanted: number;
  readonly missed: readonly string[];
  /** Listed although the answer key says no, held or ended. */
  readonly wronglyListed: readonly string[];
  /** Stored vehicles that hold labelled adverts. */
  readonly vehicles: number;
  /** One entry per stored vehicle that holds more than one real car. */
  readonly falseMerges: readonly (readonly string[])[];
  /** Real cars with at least one stored advert. */
  readonly cars: number;
  /** Real cars stored as more than one vehicle. */
  readonly falseSplits: readonly string[];
  /** Stored adverts the answer key calls live. */
  readonly live: number;
  readonly falseDelistings: readonly string[];
  /** Stored adverts the answer key calls ended. */
  readonly ended: number;
  /** Ended adverts the store still shows as for sale. */
  readonly stillShown: readonly string[];
  readonly count: Figure;
  readonly median: Figure;
  readonly lowerQuartile: Figure;
  readonly upperQuartile: Figure;
  /** Adverts a captured page showed that the answer key does not mention. */
  readonly unlabelled: readonly string[];
}

const groupBy = <T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
};

export function score(truth: Truth, universe: readonly UniverseAdvert[], result: ReplayResult): Score {
  const stored = new Map(result.adverts.map((a) => [a.key, a] as const));
  const shouldList = (label: Label): boolean => label.matches === MATCH.yes && label.live;

  const wantedKeys = [...truth].filter(([, label]) => shouldList(label)).map(([key]) => key);
  const missed = wantedKeys.filter((key) => stored.get(key)?.listed !== true);
  const wronglyListed = result.adverts
    .filter((a) => a.listed && a.live)
    .filter((a) => { const label = truth.get(a.key); return label !== undefined && !shouldList(label); })
    .map((a) => a.key);

  const labelled = result.adverts.flatMap((a) => {
    const label = truth.get(a.key);
    return label === undefined ? [] : [{ advert: a, label }];
  });
  const byVehicle = groupBy(labelled, (x) => x.advert.vehicleId);
  const falseMerges = [...byVehicle.values()]
    .map((members) => [...new Set(members.map((m) => m.label.car))])
    .filter((cars) => cars.length > 1);
  const byCar = groupBy(labelled, (x) => x.label.car);
  const falseSplits = [...byCar]
    .filter(([, members]) => new Set(members.map((m) => m.advert.vehicleId)).size > 1)
    .map(([car]) => car);

  const liveStored = labelled.filter((x) => x.label.live);
  const falseDelistings = liveStored.filter((x) => !x.advert.live).map((x) => x.advert.key);

  const endedStored = labelled.filter((x) => !x.label.live);
  const stillShown = endedStored.filter((x) => x.advert.live).map((x) => x.advert.key);

  const prices = new Map(universe.map((a) => [a.key, a.listing.price] as const));
  const truePrices = [...groupBy(wantedKeys, (key) => truth.get(key)?.car ?? key).values()]
    .map((keys) => keys.map((key) => prices.get(key) ?? truth.get(key)?.price ?? 0).filter((p) => p >= PLACEHOLDER_PRICE_BELOW_EUR))
    .filter((own) => own.length > 0)
    .map((own) => Math.min(...own));
  const expected = describe(truePrices);
  const got = result.report.current;

  return {
    wanted: wantedKeys.length, missed, wronglyListed,
    vehicles: byVehicle.size, falseMerges,
    cars: byCar.size, falseSplits,
    live: liveStored.length, falseDelistings,
    ended: endedStored.length, stillShown,
    count: { truth: expected.n, got: result.report.activeCount },
    median: { truth: expected.p50, got: got.p50 },
    lowerQuartile: { truth: expected.p25, got: got.p25 },
    upperQuartile: { truth: expected.p75, got: got.p75 },
    unlabelled: universe.map((a) => a.key).filter((key) => !truth.has(key)),
  };
}

/** Where a search stood when the benchmark was first run. Later runs may only be better. */
export interface Baseline {
  /** Matching adverts the search listed. None of them may be lost. */
  readonly correct: readonly string[];
  readonly missed: number;
  /** Shares, because a search that lists more adverts has more to get wrong. */
  readonly wronglyListedShare: number;
  readonly falseMergeShare: number;
  readonly falseSplitShare: number;
}

/** The shares a baseline holds, of one score. */
export const shares = (s: Score): Pick<Baseline, "wronglyListedShare" | "falseMergeShare" | "falseSplitShare"> => ({
  wronglyListedShare: share(s.wronglyListed.length, s.wanted - s.missed.length + s.wronglyListed.length),
  falseMergeShare: share(s.falseMerges.length, s.vehicles),
  falseSplitShare: share(s.falseSplits.length, s.cars),
});

export const correctlyListed = (truth: Truth, s: Score): string[] => {
  const missed = new Set(s.missed);
  return [...truth].filter(([key, label]) => label.matches === MATCH.yes && label.live && !missed.has(key)).map(([key]) => key).sort();
};

export const baselineOf = (truth: Truth, s: Score): Baseline => ({
  correct: correctlyListed(truth, s),
  missed: s.missed.length,
  ...shares(s),
});

export function readBaseline(path: string): Baseline | null {
  if (!existsSync(path)) return null;
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed)) return null;
  const correct = parsed["correct"];
  const missed = asNumber(parsed["missed"]);
  const wronglyListedShare = asNumber(parsed["wronglyListedShare"]);
  const falseMergeShare = asNumber(parsed["falseMergeShare"]);
  const falseSplitShare = asNumber(parsed["falseSplitShare"]);
  if (!Array.isArray(correct) || missed === null || wronglyListedShare === null || falseMergeShare === null || falseSplitShare === null) return null;
  return {
    correct: correct.flatMap((key: unknown) => (typeof key === "string" ? [key] : [])),
    missed, wronglyListedShare, falseMergeShare, falseSplitShare,
  };
}

export const share = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole);
export const deviation = (figure: Figure): number =>
  Math.abs(figure.got - figure.truth) / Math.max(Math.abs(figure.truth), 1);

/** The five rates the benchmark reports, each between 0 and 1 except the last, which is a relative deviation. */
export function rates(s: Score): { missed: number; merged: number; split: number; delisted: number; statistics: number } {
  return {
    missed: share(s.missed.length, s.wanted),
    merged: share(s.falseMerges.length, s.vehicles),
    split: share(s.falseSplits.length, s.cars),
    delisted: share(s.falseDelistings.length, s.live),
    statistics: Math.max(deviation(s.count), deviation(s.median)),
  };
}