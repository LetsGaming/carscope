import type {
  CollectionJob, EditableCriteria, MarketReport, Result, SavedSearch, Source, VehicleListing,
} from "./types";
import { ApiError } from "./errorText";

export { ApiError };

let unauthorized = (): void => {};

/** Called on every 401, so a session that ended is noticed wherever it shows first. */
export function onUnauthorized(listener: () => void): void {
  unauthorized = listener;
}

/**
 * The one place a response is trusted to match its declared type. Every route
 * serialises through a compiled response schema, so the shape is enforced on the
 * server; keeping the assertion here means no component or composable repeats it.
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const noResponse = (e: unknown): never => {
    throw new ApiError(0, e instanceof Error ? e.message : "");
  };
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      ...(init?.body === undefined ? {} : { "content-type": "application/json" }),
      // The server refuses a cookie-authenticated write without it.
      "x-carscope-request": "1",
      ...init?.headers,
    },
  }).catch(noResponse);
  // 204 and the 202 of a submission have no body.
  const text = await res.text().catch(noResponse);
  let body: unknown;
  try {
    body = text === "" ? undefined : JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (!res.ok) {
    if (res.status === 401) unauthorized();
    const message =
      typeof body === "object" && body !== null && "message" in body
        ? String((body as { message: unknown }).message)
        : res.statusText;
    throw new ApiError(res.status, message);
  }
  return body as T;
}

/** Criteria travel flat on the query string, so a search is a plain GET. */
export function queryString(
  c: EditableCriteria,
  extra: Record<string, string | number | boolean>,
): string {
  const q = new URLSearchParams();
  const put = (key: string, value: string | number | boolean | null): void => {
    if (value !== null && value !== "" && value !== false) q.set(key, String(value));
  };
  put("text", [c.make, c.model, c.text].filter(Boolean).join(" ").trim());
  put("priceMin", c.priceEur.min); put("priceMax", c.priceEur.max);
  put("kmMin", c.mileageKm.min); put("kmMax", c.mileageKm.max);
  put("yearMin", c.registrationYear.min); put("yearMax", c.registrationYear.max);
  put("psMin", c.powerPs.min); put("psMax", c.powerPs.max);
  put("fuel", c.fuel); put("gearbox", c.gearbox);
  put("sellerType", c.sellerType); put("bodyStyle", c.bodyStyle);
  put("markets", c.markets.join(",")); put("postalCode", c.postalCode);
  put("radiusKm", c.radiusKm); put("excludeDamaged", c.excludeDamaged);
  for (const [key, value] of Object.entries(extra)) put(key, value);
  return q.toString();
}

export const api = {
  session: (): Promise<{ owner: boolean; loginAvailable: boolean }> => request("/session"),
  login: (password: string): Promise<void> =>
    request("/session", { method: "POST", body: JSON.stringify({ password }) }),
  logout: (): Promise<void> => request("/session", { method: "DELETE" }),
  submitSearch: (name: string, criteria: EditableCriteria): Promise<void> =>
    request("/submissions", { method: "POST", body: JSON.stringify({ name, criteria }) }),
  submissions: (): Promise<SavedSearch[]> => request("/submissions"),
  acceptSubmission: (id: string): Promise<SavedSearch> =>
    request(`/submissions/${id}/accept`, { method: "POST" }),
  rejectSubmission: (id: string): Promise<void> => request(`/submissions/${id}`, { method: "DELETE" }),
  listSearches: (): Promise<SavedSearch[]> => request("/searches"),
  createSearch: (name: string, criteria: EditableCriteria): Promise<SavedSearch> =>
    request("/searches", { method: "POST", body: JSON.stringify({ name, criteria }) }),
  updateSearch: (id: string, name: string, criteria: EditableCriteria): Promise<SavedSearch> =>
    request(`/searches/${id}`, { method: "PUT", body: JSON.stringify({ name, criteria }) }),
  deleteSearch: (id: string): Promise<void> => request(`/searches/${id}`, { method: "DELETE" }),
  // The server's default is active-only, and queryString leaves out a boolean
  // false, so the flag travels as text.
  results: (criteria: EditableCriteria, active: boolean, held = false): Promise<Result[]> =>
    request(`/vehicles?${queryString(criteria, { active: String(active), ...(held ? { held: "true" } : {}) })}`),
  releaseVehicle: (id: string): Promise<void> =>
    request(`/vehicles/${id}/release`, { method: "POST" }),
  hideVehicle: (id: string): Promise<void> => request(`/vehicles/${id}`, { method: "DELETE" }),
  restoreVehicle: (id: string): Promise<void> =>
    request(`/vehicles/${id}/restore`, { method: "POST" }),
  market: (criteria: EditableCriteria, months: number): Promise<MarketReport> =>
    request(`/market?${queryString(criteria, { months })}`),
  sources: (): Promise<Source[]> => request("/sources"),
  setSource: (id: string, enabled: boolean): Promise<Source[]> =>
    request(`/sources/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  collect: (criteria: EditableCriteria, force: boolean): Promise<CollectionJob> =>
    request(`/collect?${queryString(criteria, { force })}`, { method: "POST" }),
  job: (): Promise<CollectionJob | null> => request("/collect"),
  jobStream: (): EventSource | null =>
    typeof EventSource === "undefined" ? null : new EventSource("/api/events"),
};

export interface VehicleDetail {
  id: string; make: string; model: string; variant: string | null;
  bodyStyle: string | null; firstRegistration: string | null;
  mileageKm: number | null; powerW: number | null;
  fuel: string | null; gearbox: string | null;
  sellerType: string | null; sellerName: string | null;
  market: string; city: string | null; postalCode: string | null;
  description: string | null;
  delistedAt: string | null;
  daysListed: number; firstListedAt: string | null; priceChangeCount: number;
  currentPrice: PriceSnapshot; firstPrice: PriceSnapshot;
  photos: { url: string; localPath: string | null; position: number }[];
  listings: VehicleListing[];
  /** The first saved search that lists the car. */
  comparisonSearch: { id: string; name: string } | null;
}

export interface PriceSnapshot {
  observedAt: string; baseAmount: number; amount: number; currency: string; sourceId: string;
}

export const vehicleApi = {
  searchMarket: (searchId: string): Promise<MarketReport> =>
    request(`/searches/${encodeURIComponent(searchId)}/market`),
  detail: (id: string): Promise<VehicleDetail> => request(`/vehicles/${id}`),
  prices: (id: string): Promise<PriceSnapshot[]> => request(`/vehicles/${id}/prices`),
};
