import { onMounted, ref, shallowRef } from "vue";
import { api, ApiError, vehicleApi, type PriceSnapshot, type VehicleDetail } from "./api";
import { staleNotice } from "./sourceState";
import type { MarketReport } from "./types";

const missing = (e: unknown): boolean => e instanceof ApiError && e.status === 404;

/**
 * One car and the market it is compared with: the saved search the address names,
 * else the first one that lists the car.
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

  async function loadWarning(): Promise<void> {
    // The page stands without it; the header of the list reports the sources too.
    warning.value = staleNotice(await api.sources().catch(() => []));
  }

  async function loadCar(): Promise<void> {
    try {
      [vehicle.value, history.value] = await Promise.all([vehicleApi.detail(id), vehicleApi.prices(id)]);
    } catch (e) {
      error.value = missing(e) ? "Dieses Fahrzeug ist nicht vorhanden." : "Das Fahrzeug konnte nicht geladen werden.";
    }
  }

  async function loadMarket(from: string): Promise<void> {
    try {
      market.value = await vehicleApi.searchMarket(from);
      marketNote.value = null;
    } catch (e) {
      marketNote.value = missing(e)
        ? "Die Suche dieses Vergleichs ist nicht mehr vorhanden."
        : "Der Marktvergleich konnte nicht geladen werden.";
    }
  }

  onMounted(async () => {
    void loadWarning();
    if (searchId !== null) {
      await Promise.all([loadCar(), loadMarket(searchId)]);
      return;
    }
    await loadCar();
    if (vehicle.value === null) return;
    const holding = vehicle.value.comparisonSearch;
    if (holding === null) {
      marketNote.value = "Kein Marktvergleich: Keine gespeicherte Suche enthält dieses Fahrzeug.";
      return;
    }
    chosenSearch.value = holding.name;
    await loadMarket(holding.id);
  });

  return { vehicle, history, market, marketNote, chosenSearch, warning, error };
}
