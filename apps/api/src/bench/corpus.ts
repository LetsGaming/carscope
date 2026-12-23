import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { asNumber, asString, isRecord, type Transport } from "@carscope/collector";

/** The pages the collector asked for itself. Any other shape is an extra query for the answer key. */
export const COLLECTOR_SHAPE = "collector";
const MANIFEST_FILE = "manifest.json";
/** A request that threw instead of answering. */
export const NO_ANSWER = 0;

export interface Capture {
  readonly seq: number;
  readonly shape: string;
  /** Known for an extra query; the collector's own pages are told apart by host. */
  readonly sourceId: string | null;
  readonly url: string;
  readonly status: number;
  readonly file: string | null;
  readonly at: string;
}

export interface Manifest {
  readonly searchId: string;
  readonly round: string;
  readonly captures: readonly Capture[];
}

function toCapture(entry: unknown): Capture[] {
  if (!isRecord(entry)) return [];
  const seq = asNumber(entry["seq"]);
  const shape = asString(entry["shape"]);
  const url = asString(entry["url"]);
  const status = asNumber(entry["status"]);
  const at = asString(entry["at"]);
  if (seq === null || shape === null || url === null || status === null || at === null) return [];
  return [{ seq, shape, url, status, at, sourceId: asString(entry["sourceId"]), file: asString(entry["file"]) }];
}

export function readManifest(dir: string): Manifest | null {
  const path = join(dir, MANIFEST_FILE);
  if (!existsSync(path)) return null;
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed)) return null;
  const searchId = asString(parsed["searchId"]);
  const round = asString(parsed["round"]);
  const captures = parsed["captures"];
  if (searchId === null || round === null || !Array.isArray(captures)) return null;
  return { searchId, round, captures: captures.flatMap(toCapture) };
}

export const readCapture = (dir: string, capture: Capture): string | null =>
  capture.file === null ? null : readFileSync(join(dir, capture.file), "utf8");

/** Saves every page next to a manifest that says which request it answered. */
export class Recorder {
  readonly #dir: string;
  readonly #searchId: string;
  readonly #round: string;
  #captures: Capture[];

  constructor(dir: string, searchId: string, round: string) {
    mkdirSync(dir, { recursive: true });
    this.#dir = dir;
    this.#searchId = searchId;
    this.#round = round;
    this.#captures = [...(readManifest(dir)?.captures ?? [])];
  }

  /** A repeated recording replaces the earlier one of the same shape. */
  reset(shape: string): void {
    this.#captures = this.#captures.filter((c) => c.shape !== shape);
    this.#flush();
  }

  save(shape: string, sourceId: string | null, url: string, status: number, body: string | null): void {
    const seq = this.#captures.reduce((max, c) => Math.max(max, c.seq), 0) + 1;
    const file = body === null ? null : `${String(seq).padStart(4, "0")}.html`;
    if (file !== null && body !== null) writeFileSync(join(this.#dir, file), body);
    this.#captures.push({ seq, shape, sourceId, url, status, file, at: new Date().toISOString() });
    this.#flush();
  }

  readonly wrap = (inner: Transport): Transport => async (url, init) => {
    const accept = new Headers(init.headers).get("accept") ?? "";
    if (accept.startsWith("image/")) return inner(url, init);
    let res: Response;
    try {
      res = await inner(url, init);
    } catch (e) {
      this.save(COLLECTOR_SHAPE, null, url, NO_ANSWER, null);
      throw e;
    }
    this.save(COLLECTOR_SHAPE, null, url, res.status, await res.clone().text());
    return res;
  };

  #flush(): void {
    const manifest: Manifest = { searchId: this.#searchId, round: this.#round, captures: this.#captures };
    writeFileSync(join(this.#dir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 1)}\n`);
  }
}
