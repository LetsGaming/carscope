export const SORTS = ["vsMedian", "price", "days", "mileage", "changes"] as const;
export type Sort = (typeof SORTS)[number];

/** What the list shows, as far as the address keeps it. */
export interface ListState {
  readonly sort: Sort;
  readonly belowMedian: boolean;
  readonly scope: "active" | "all";
  readonly page: number;
  readonly searchId: string | null;
  /** The car the pane shows. */
  readonly carId: string | null;
}

const PAGE = /^[1-9]\d{0,4}$/;

/** The address is typed by anyone: a value it does not know counts as absent. */
export function readListQuery(query: Readonly<Record<string, unknown>>): ListState {
  const { sort, unter, zeitraum, seite, suche, fahrzeug } = query;
  return {
    sort: SORTS.find((known) => known === sort) ?? "vsMedian",
    belowMedian: unter === "1",
    scope: zeitraum === "alle" ? "all" : "active",
    page: typeof seite === "string" && PAGE.test(seite) ? Number(seite) : 1,
    searchId: typeof suche === "string" && suche !== "" ? suche : null,
    carId: typeof fahrzeug === "string" && fahrzeug !== "" ? fahrzeug : null,
  };
}

/** Defaults stay out, so an untouched list has a short address. */
export function writeListQuery(state: ListState): Record<string, string> {
  return {
    ...(state.searchId === null ? {} : { suche: state.searchId }),
    ...(state.sort === "vsMedian" ? {} : { sort: state.sort }),
    ...(state.belowMedian ? { unter: "1" } : {}),
    ...(state.scope === "all" ? { zeitraum: "alle" } : {}),
    ...(state.page === 1 ? {} : { seite: String(state.page) }),
    ...(state.carId === null ? {} : { fahrzeug: state.carId }),
  };
}
