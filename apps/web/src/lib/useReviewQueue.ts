import { ref, shallowRef } from "vue";
import { api, ApiError } from "./api";
import type { SavedSearch } from "./types";

/** Searches that visitors proposed and that wait for the owner. */
export function useReviewQueue() {
  const submissions = shallowRef<SavedSearch[]>([]);
  const error = ref<string | null>(null);

  /** True while an action runs, so a second click cannot repeat it. */
  const busy = ref(false);

  /** Runs one action, then reads the queue again whatever it did. */
  async function attempt(work: () => Promise<unknown>): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    error.value = null;
    try {
      await work();
    } catch (e) {
      // 401: the session ended, which the session state reports itself.
      if (e instanceof ApiError && e.status === 401) {
        busy.value = false;
        return;
      }
      error.value = e instanceof ApiError && e.status === 404
        ? "Der Vorschlag ist nicht mehr vorhanden."
        : "Anfrage fehlgeschlagen.";
    }
    try {
      submissions.value = await api.submissions();
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) {
        error.value = "Die Vorschläge konnten nicht geladen werden.";
      }
    }
    busy.value = false;
  }

  const load = (): Promise<void> => attempt(async () => {});
  const accept = (id: string): Promise<void> => attempt(() => api.acceptSubmission(id));
  const reject = (id: string): Promise<void> => attempt(() => api.rejectSubmission(id));
  const clear = (): void => {
    submissions.value = [];
    error.value = null;
  };

  return { submissions, error, busy, load, accept, reject, clear };
}
