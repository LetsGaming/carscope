import { MARKET, emptyCriteria, type Criteria } from "@carscope/core";

export interface BenchSearch {
  readonly id: string;
  readonly name: string;
  readonly criteria: Criteria;
  /** Not run through the benchmark until the final report, so nothing is tuned to it. */
  readonly heldOut: boolean;
}

const search = (
  id: string, text: string, heldOut = false, markets: Criteria["markets"] = [],
): BenchSearch => ({ id, name: text, criteria: { ...emptyCriteria(), text, markets }, heldOut });

/** One search per shape a search can take: generation code, common model, multi-word make, rare car, several countries. */
export const BENCH_SEARCHES: readonly BenchSearch[] = [
  search("skyline-r34", "Nissan Skyline R34"),
  search("golf-gti", "VW Golf GTI"),
  search("e46-330i", "BMW 330i E46"),
  search("s2000", "Honda S2000"),
  search("mx5", "Mazda MX-5", false, [MARKET.de, MARKET.at, MARKET.nl]),
  search("defender", "Land Rover Defender", true),
  search("porsche-993", "Porsche 911 993", true),
];
