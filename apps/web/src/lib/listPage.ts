export const PAGE_SIZE = 24;

/** A line of the list: a car, or the undo line in the place of a removed one. */
export interface ListEntry<T> {
  readonly car: T;
  readonly removed: boolean;
}

/** The removed car keeps its line, so no later car moves up a place or a page. */
export function withUndo<T>(cars: readonly T[], removed: T | null, at: number): ListEntry<T>[] {
  const entries: ListEntry<T>[] = cars.map((car) => ({ car, removed: false }));
  if (removed !== null) entries.splice(Math.max(0, at), 0, { car: removed, removed: true });
  return entries;
}

export const pageCountOf = (lines: number): number => Math.max(1, Math.ceil(lines / PAGE_SIZE));

export const pageOf = <T>(lines: readonly T[], page: number): T[] =>
  lines.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

export const pageHolding = (index: number): number => Math.floor(index / PAGE_SIZE) + 1;
