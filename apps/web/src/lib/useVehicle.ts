import { onMounted, ref, shallowRef } from "vue";
import { ApiError, vehicleApi, type PriceSnapshot, type VehicleDetail } from "./api";
import type { MarketReport } from "./types";

const missing = (e: unknown): boolean => e instanceof ApiError && e.status === 404;

/** One car and, when a saved search is named, the market it is compared with. */
export function useVehicle(id: string, searchId: string | null) {
  const vehicle = shallowRef<VehicleDetail | null>(null);
  const history = shallowRef<PriceSnapshot[]>([]);
  const market = shallowRef<MarketReport | null>(null);
  const error = ref<string | null>(null);
  const marketNote = ref<string | null>(searchId === null
    ? "Keine Vergleichsmenge gewählt. Den Marktvergleich zeigt diese Seite, wenn sie aus der Liste einer gespeicherten Suche geöffnet wird."
    : "Marktvergleich lädt …");

  async function loadCar(): Promise<void> {
    try {
      [vehicle.value, history.value] = await Promise.all([vehicleApi.detail(id), vehicleApi.prices(id)]);
    } catch (e) {
      error.value = missing(e) ? "Dieses Fahrzeug ist nicht vorhanden." : "Das Fahrzeug konnte nicht geladen werden.";
    }
  }

  async function loadMarket(): Promise<void> {
    if (searchId === null) return;
    try {
      market.value = await vehicleApi.searchMarket(searchId);
      marketNote.value = null;
    } catch (e) {
      marketNote.value = missing(e)
        ? "Die Suche dieses Vergleichs ist nicht mehr vorhanden."
        : "Der Marktvergleich konnte nicht geladen werden.";
    }
  }

  onMounted(() => void Promise.all([loadCar(), loadMarket()]));

  return { vehicle, history, market, marketNote, error };
}
