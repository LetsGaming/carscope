import type { Criteria, Market, PriceSnapshot, RawListing, SourceAdapter, Vehicle } from "@carscope/core";
import type { StoredPhoto } from "./images.ts";

export interface ResolvedVehicle {
  readonly vehicle: Vehicle;
  readonly created: boolean;
}

/**
 * What the collector needs from storage. The API owns the implementation, so
 * the collector never sees SQL and can be tested against an in-memory double.
 */
export interface CollectorStore {
  resolveVehicle(
    raw: RawListing,
    adapter: SourceAdapter,
    imageHash: string | null,
    market: Market,
  ): ResolvedVehicle;
  upsertListing(
    vehicleId: string,
    raw: RawListing,
    adapter: SourceAdapter,
    observedAt: string,
    searchId: string,
    /** The country the advert was found under, for an advert that does not state one. */
    market?: Market,
  ): void;
  recordPrice(snapshot: PriceSnapshot): void;
  markDelisted(
    sourceId: string,
    searchId: string,
    seenIds: readonly string[],
    observedAt: string,
    runStartedAt: string,
    /** The country that was read to the end. Adverts of other countries are left alone. */
    market?: Market,
  ): number;
  /** The adverts of one source and search, in one country, that were seen at or after a time. */
  seenSince?(sourceId: string, searchId: string, since: string, market: Market): string[];
  galleryState(vehicleId: string, sourceId: string, sourceListingId: string): GalleryState;
  /** A photo without a file never displaces one that has a file. */
  savePhotos(vehicleId: string, photos: readonly StoredPhoto[]): void;
  setListingImageHash(sourceId: string, sourceListingId: string, hash: string | null): void;
  setImageHash(vehicleId: string, hash: string | null): void;
  saveDetail(vehicleId: string, detail: Partial<RawListing>, at: string): void;
  needsDetail(vehicleId: string): boolean;
  recordRun(run: CollectionRun): void;
}

export interface GalleryState {
  /** The image set this advert last supplied or matched. */
  readonly listingHash: string | null;
  /** The image set of the stored gallery. */
  readonly galleryHash: string | null;
  /** Whether the car has no other advert. */
  readonly soleAdvert: boolean;
  readonly photos: readonly { readonly url: string; readonly localPath: string | null }[];
}

export interface LookupCache {
  get(key: string): string | null;
  set(key: string, value: string | null): void;
}

export interface PhotoFetcher {
  ensure(vehicleId: string, urls: readonly string[]): Promise<StoredPhoto[]>;
}

export const RUN_STATUS = {
  ok: "ok",
  blocked: "blocked",
  error: "error",
  skipped: "skipped",
} as const;
export type RunStatus = (typeof RUN_STATUS)[keyof typeof RUN_STATUS];

export interface CollectionRun {
  readonly sourceId: string;
  readonly searchId: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly fetched: number;
  readonly kept: number;
  readonly created: number;
  readonly merged: number;
  readonly delisted: number;
  readonly photos: number;
  /** Listings the portal returned that did not survive the post-filter. */
  readonly dropped: number;
  readonly status: RunStatus;
  /**
   * Whether the source was read to the end. A run stopped by the page limit or
   * the deadline saw part of what the portal offered, so it must not start the
   * clock that keeps the source from being asked again.
   */
  readonly complete: boolean;
  readonly note: string | null;
}

export interface SavedSearch {
  readonly id: string;
  readonly name: string;
  readonly criteria: Criteria;
}
