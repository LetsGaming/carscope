import { ref, shallowRef } from "vue";
import { api, ApiError } from "./api";
import type { SavedSearch } from "./types";

/** Searches that visitors proposed and that wait for the owner. */
export function useReviewQueue() {
  const submissions = shallowRef<SavedSearch[]>([]);
  const error = ref<string | null>(null);

  /** Runs one action, then reads the queue again whatever it did. */
  async function attempt(work: () => Promise<unknown>): Promise<void> {
    error.value = null;
    try {
      await work();
    } catch (e) {
      // 401: the session ended, which the session state reports itself.
      if (e instanceof ApiError && e.status === 401) return;
      error.value = e instanceof ApiError && e.status === 404
        ? "Der Vorschlag ist nicht mehr vorhanden."
        : "Anfrage fehlgeschlagen.";
    }
    try {
      submissions.value = await api.submissions();
    } catch {
      submissions.value = [];
    }
  }

  const load = (): Promise<void> => attempt(async () => {});
  const accept = (id: string): Promise<void> => attempt(() => api.acceptSubmission(id));
  const reject = (id: string): Promise<void> => attempt(() => api.rejectSubmission(id));
  const clear = (): void => {
    submissions.value = [];
    error.value = null;
  };

  return { submissions, error, load, accept, reject, clear };
}
