import { invalidRanges, MAX_SEARCH_WORDS, searchWords, type Criteria } from "@carscope/core";
import { Invalid, QueueFull } from "./errors.ts";

const MAX_WAITING_SUBMISSIONS = 20;

export function assertQueueOpen(waiting: number): void {
  if (waiting >= MAX_WAITING_SUBMISSIONS) {
    throw new QueueFull("Es warten schon zu viele Suchen auf die Prüfung.");
  }
}

/**
 * The rules every endpoint that accepts criteria enforces and a schema cannot
 * express. A range whose minimum exceeds its maximum matches nothing, so it is
 * a client mistake rather than an empty result. The word limit spans three
 * fields. The messages reach the user, hence German.
 */
export function assertCriteriaValid(criteria: Criteria): void {
  const inverted = invalidRanges(criteria);
  if (inverted.length > 0) throw new Invalid(`inverted range: ${inverted.join(", ")}`);
  if (searchWords(criteria).length > MAX_SEARCH_WORDS) {
    throw new Invalid(`Der Suchtext darf höchstens ${MAX_SEARCH_WORDS} Wörter haben.`);
  }
}
