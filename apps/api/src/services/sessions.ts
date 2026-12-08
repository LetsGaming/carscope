import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { DAY_MS } from "@carscope/core";

export const SESSION_COOKIE = "carscope_session";
export const SESSION_TTL_MS = 30 * DAY_MS;

const TOKEN_BYTES = 32;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const KEY_BYTES = 32;

const derive = promisify<string, Buffer, number, Buffer>(scrypt);

export async function verifyPassword(attempt: string, expected: string): Promise<boolean> {
  const salt = randomBytes(16);
  const [a, b] = await Promise.all([derive(attempt, salt, KEY_BYTES), derive(expected, salt, KEY_BYTES)]);
  return timingSafeEqual(a, b);
}

export const newSessionToken = (): string => randomBytes(TOKEN_BYTES).toString("base64url");

/** Keyed by the password, so changing the password orphans every stored session. */
export const sessionHash = (token: string, password: string): string =>
  createHmac("sha256", password).update(token).digest("hex");

export function readSessionCookie(header: string | undefined): string | null {
  const prefix = `${SESSION_COOKIE}=`;
  for (const part of header?.split(";") ?? []) {
    const pair = part.trim();
    if (!pair.startsWith(prefix)) continue;
    const value = pair.slice(prefix.length);
    if (TOKEN_SHAPE.test(value)) return value;
  }
  return null;
}
