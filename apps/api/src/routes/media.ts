import type { Photo } from "@carscope/core";

export const MEDIA_PREFIX = "/media/";
/** Stored paths start with this folder, so it is part of every photo URL. */
export const PHOTOS_DIR = "photos";

/** A stored photo is served locally; an unfetched one still points at the source. */
export function photoUrl(photo: Photo): string {
  return photo.localPath === null ? photo.url : MEDIA_PREFIX + photo.localPath;
}
