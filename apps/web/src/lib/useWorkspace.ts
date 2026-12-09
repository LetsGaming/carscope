import { ref, shallowRef, type Ref } from "vue";
import { DEFAULT_WINDOW_MONTHS } from "@carscope/core";
import { api, ApiError } from "./api";
import { errorText, UserError } from "./errorText";
import { useCollectionProgress } from "./useCollectionProgress";
import { useSession } from "./useSession";
import { rebaseCriteria, sameCriteria } from "./searchForm";
import {
  copyCriteria, emptyCriteria,
  type EditableCriteria, type MarketReport, type Result, type SavedSearch,
} from "./types";

const UNDO_MS = 8_000;

/**
 * All server state for the workspace lives here rather than in components, so
 * views only render and emit. Watching a running collection is its own
 * composable; this one owns the searches, the results and the report.
 */
export function useWorkspace() {
  const progress = useCollectionProgress();
  const { owner } = useSession();
  /** True after a visitor proposed the search on screen. */
  const sent = ref(false);
  const searches = shallowRef<SavedSearch[]>([]);
  /** Whether the list was read as the owner. A visitor's copy lacks the location. */
  let listAsOwner = false;
  /** What the form was filled from, to tell an edit from the stored search. */
  let base: { criteria: EditableCriteria; asOwner: boolean } = { criteria: emptyCriteria(), asOwner: false };
  const activeId = ref<string | null>(null);
  const criteria = ref<EditableCriteria>(emptyCriteria());
  const results = shallowRef<Result[]>([]);
  /** The saved search whose own criteria produced the results; null for a one-off query. */
  const resultsSearchId = ref<string | null>(null);
  const market = shallowRef<MarketReport | null>(null);
  const removed = shallowRef<Result | null>(null);
  /** Wanted ads and placeholder prices, kept out of the list. Loaded when asked for. */
  const heldResults = shallowRef<Result[]>([]);
  const showHeld = ref(false);
  /** "all" also lists cars whose adverts have gone offline. */
  const scope = ref<"active" | "all">("active");
  const loading = ref(false);
  const collecting = ref(false);
  const error: Ref<string | null> = ref(null);
  const deleting = shallowRef<SavedSearch | null>(null);
  let deleteTimer: ReturnType<typeof setTimeout> | undefined;

  async function guard(work: () => Promise<void>): Promise<void> {
    error.value = null;
    try {
      await work();
    } catch (e) {
      // 401: the session ended, which the session state reports itself.
      if (e instanceof ApiError && e.status === 401) return;
      error.value = errorText(e);
    }
  }

  const readSearches = async (): Promise<void> => {
    const asOwner = owner.value;
    const list = await api.listSearches();
    searches.value = list.filter((s) => s.id !== deleting.value?.id);
    listAsOwner = asOwner;
  };

  /** Reads the list only: the selection and the form stay as they are. */
  const reloadSearches = (): Promise<void> => guard(readSearches);

  /** Opens the wanted search, or the first one where it is not there. */
  const loadSearches = (wanted: string | null = null): Promise<void> => guard(async () => {
    await readSearches();
    const first = searches.value.find((s) => s.id === wanted) ?? searches.value[0];
    if (activeId.value === null && first) await select(first.id);
    else await refresh();
  });

  const select = (id: string): Promise<void> => guard(async () => {
    activeId.value = id;
    removed.value = null;
    sent.value = false;
    const found = searches.value.find((s) => s.id === id);
    // A copy, not a reference: the form writes into its ranges, and a shallow
    // copy would edit the entry still sitting in the rail.
    if (found) {
      criteria.value = copyCriteria(found.criteria);
      base = { criteria: copyCriteria(found.criteria), asOwner: listAsOwner };
    }
    await refresh();
  });

  /** Runs against everything already collected. Saving is not a precondition. */
  /**
   * A collection run refreshes about once a second and does not wait for the
   * previous one, so several are in flight at once and they do not come back in
   * the order they were sent. Without this counter the last response to arrive
   * won, which could be the oldest: the offers were in the database and the list
   * showed what the query had returned before they were written.
   */
  let issued = 0;

  const refresh = (): Promise<void> => guard(async () => {
    issued += 1;
    const ticket = issued;
    loading.value = true;
    try {
      // Both requests read the criteria as they were when the search started,
      // so typing while one is in flight cannot change what was asked for.
      const snapshot = copyCriteria(criteria.value);
      const saved = sameCriteria(snapshot, base.criteria) ? activeId.value : null;
      const [r, m] = await Promise.all([
        api.results(snapshot, scope.value === "active"),
        api.market(snapshot, DEFAULT_WINDOW_MONTHS),
      ]);
      // A response older than one already applied is discarded, not shown.
      if (ticket !== issued) return;
      results.value = r;
      resultsSearchId.value = saved;
      market.value = m;
    } finally {
      // Only the newest request owns the loading flag, or an early one finishing
      // late would clear it while the current one is still running.
      if (ticket === issued) loading.value = false;
    }
  });

  /** Brings the form up to the newly read copy of the selected search, keeping edits. */
  const rebaseForm = (): void => {
    const found = searches.value.find((s) => s.id === activeId.value);
    if (!found) {
      activeId.value = null;
      return;
    }
    criteria.value = rebaseCriteria(criteria.value, base.criteria, copyCriteria(found.criteria));
    base = { criteria: copyCriteria(found.criteria), asOwner: listAsOwner };
  };

  /** A visitor cannot save: the search goes to the owner's review queue. */
  const submit = async (name: string): Promise<void> => {
    sent.value = false;
    try {
      await api.submitSearch(name, criteria.value);
      sent.value = true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        throw new UserError("Gerade werden keine weiteren Vorschläge angenommen. Bitte später erneut versuchen.");
      }
      if (e instanceof ApiError && e.status === 413) throw new UserError("Die Suche ist zu lang zum Senden.");
      throw e;
    }
  };

  const save = (name: string): Promise<void> => guard(async () => {
    if (!owner.value) return submit(name);
    // Saving a visitor's copy would erase the stored postal code and radius.
    if (activeId.value !== null && !base.asOwner) {
      await reloadSearches();
      if (!listAsOwner) throw new UserError("Die gespeicherte Suche ist nicht geladen. Bitte erneut versuchen.");
      rebaseForm();
    }
    const id = activeId.value;
    const saved = id === null
      ? await api.createSearch(name, criteria.value)
      : await api.updateSearch(id, name, criteria.value);
    searches.value = [...searches.value.filter((s) => s.id !== saved.id), saved]
      .sort((a, b) => a.name.localeCompare(b.name));
    await select(saved.id);
  });

  /**
   * A saved search takes its webhooks with it, so the server is only told once
   * the chance to undo has passed.
   */
  const commitRemove = (): Promise<void> => guard(async () => {
    const gone = deleting.value;
    if (gone === null) return;
    clearTimeout(deleteTimer);
    deleting.value = null;
    await api.deleteSearch(gone.id);
  });

  const remove = async (id: string): Promise<void> => {
    await commitRemove();
    const gone = searches.value.find((s) => s.id === id);
    if (!gone) return;
    deleting.value = gone;
    searches.value = searches.value.filter((s) => s.id !== id);
    if (activeId.value === id) {
      activeId.value = null;
      results.value = [];
      market.value = null;
    }
    deleteTimer = setTimeout(() => void commitRemove(), UNDO_MS);
  };

  const undoRemove = async (): Promise<void> => {
    const back = deleting.value;
    if (back === null) return;
    clearTimeout(deleteTimer);
    deleting.value = null;
    searches.value = [...searches.value, back].sort((a, b) => a.name.localeCompare(b.name));
    await select(back.id);
  };

  /**
   * For a car the filters cannot tell apart from a real hit. It is hidden, not
   * deleted, so the next collection does not bring it back and undo can.
   */
  const hideResult = (id: string): Promise<void> => guard(async () => {
    const gone = results.value.find((r) => r.id === id) ?? null;
    await api.hideVehicle(id);
    removed.value = gone;
    results.value = results.value.filter((r) => r.id !== id);
    await refresh();
  });

  const undoHide = (): Promise<void> => guard(async () => {
    const gone = removed.value;
    if (gone === null) return;
    await api.restoreVehicle(gone.id);
    removed.value = null;
    await refresh();
  });

  const loadHeld = (): Promise<void> => guard(async () => {
    heldResults.value = await api.results(copyCriteria(criteria.value), true, true);
  });

  const toggleHeld = async (): Promise<void> => {
    showHeld.value = !showHeld.value;
    if (showHeld.value) await loadHeld();
  };

  /** The rules were wrong about this one: it is a real listing. */
  const releaseHeld = (id: string): Promise<void> => guard(async () => {
    await api.releaseVehicle(id);
    await Promise.all([refresh(), loadHeld()]);
  });

  const setScope = (next: "active" | "all"): Promise<void> => {
    scope.value = next;
    return refresh();
  };

  const reset = (): void => {
    activeId.value = null;
    criteria.value = emptyCriteria();
    base = { criteria: emptyCriteria(), asOwner: owner.value };
    removed.value = null;
    sent.value = false;
  };

  /**
   * Visitors and the owner get different data and controls, so a login or a
   * logout drops what only the owner may see and reads the searches again.
   */
  const ownerChanged = async (): Promise<void> => {
    sent.value = false;
    if (!owner.value) {
      clearTimeout(deleteTimer);
      deleting.value = null;
      removed.value = null;
      showHeld.value = false;
      heldResults.value = [];
      progress.stop();
      listAsOwner = false;
      searches.value = searches.value.map((s) => ({
        ...s, criteria: { ...s.criteria, postalCode: null, radiusKm: null },
      }));
    }
    await reloadSearches();
    // Only a reading that matches the new role may reach the form.
    if (activeId.value !== null && listAsOwner === owner.value) rebaseForm();
    await refresh();
  };

  /**
   * A search reaches the portals as well as the database. The local query
   * answers at once; the collection run is followed in the background so
   * results appear as each source finishes rather than after all of them.
   */
  const search = (): Promise<void> => guard(async () => {
    sent.value = false;
    removed.value = null;
    await refresh();
    if (!owner.value) return;
    collecting.value = true;
    try {
      await progress.follow(await api.collect(criteria.value, false), refresh);
    } finally {
      collecting.value = false;
    }
    await refresh();
  });

  return {
    searches, activeId, criteria, results, resultsSearchId, market, removed, scope, heldResults, showHeld,
    loading, collecting, deleting, undoRemove, commitRemove, sent, ownerChanged,
    job: progress.job, error,
    loadSearches, reloadSearches, select, refresh, save, remove, hideResult, undoHide, setScope, toggleHeld, releaseHeld, reset, search,
  };
}
