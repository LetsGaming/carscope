import { onMounted, ref, shallowRef } from "vue";
import { api, ApiError, vehicleApi, type PriceSnapshot, type VehicleDetail } from "./api";
import { staleNotice } from "./sourceState";
import type { MarketReport } from "./types";

const missing = (e: unknown): boolean => e instanceof ApiError && e.status === 404;

/**
 * One car and the market it is compared with: the saved search the address names,
 * else, or if that one is gone, the first one that lists the car.
 */
export function useVehicle(id: string, searchId: string | null) {
  const vehicle = shallowRef<VehicleDetail | null>(null);
  const history = shallowRef<PriceSnapshot[]>([]);
  const market = shallowRef<MarketReport | null>(null);
  const error = ref<string | null>(null);
  const marketNote = ref<string | null>("Marktvergleich lädt …");
  /** Named only where the page chose the search itself. */
  const chosenSearch = ref<string | null>(null);
  const warning = ref<string | null>(null);
  /** Portal names by source id. */
  const portals = shallowRef<Readonly<Record<string, string>>>({});

  async function loadWarning(): Promise<void> {
    // The page stands without it; the header of the list reports the sources too.
    const sources = await api.sources().catch(() => []);
    warning.value = staleNotice(sources);
    portals.value = Object.fromEntries(sources.map((s) => [s.id, s.label]));
  }

  async function loadCar(): Promise<void> {
    try {
      [vehicle.value, history.value] = await Promise.all([vehicleApi.detail(id), vehicleApi.prices(id)]);
    } catch (e) {
      error.value = missing(e) ? "Dieses Fahrzeug ist nicht vorhanden." : "Das Fahrzeug konnte nicht geladen werden.";
    }
  }

  /** False where the search does not exist, so that another one can take its place. */
  async function loadMarket(from: string): Promise<boolean> {
    try {
      market.value = await vehicleApi.searchMarket(from);
      marketNote.value = null;
    } catch (e) {
      if (missing(e)) return false;
      marketNote.value = "Der Marktvergleich konnte nicht geladen werden.";
    }
    return true;
  }

  onMounted(async () => {
    void loadWarning();
    const [, named] = await Promise.all([loadCar(), searchId === null ? false : loadMarket(searchId)]);
    if (named || vehicle.value === null) return;
    const holding = vehicle.value.comparisonSearch;
    if (holding === null) {
      marketNote.value = "Kein Marktvergleich: Keine gespeicherte Suche enthält dieses Fahrzeug.";
      return;
    }
    chosenSearch.value = holding.name;
    if (!await loadMarket(holding.id)) marketNote.value = "Die Suche dieses Vergleichs ist nicht mehr vorhanden.";
  });

  return { vehicle, history, market, marketNote, chosenSearch, warning, portals, error };
}
