import { isIPv6 } from "node:net";
import fp from "fastify-plugin";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import { MINUTE_MS } from "@carscope/core";
import { isOwner } from "./auth.ts";
import type { Config } from "../config.ts";

export interface RateLimitTier {
  readonly max: number | ((req: FastifyRequest) => number);
  readonly timeWindow: number;
}

declare module "fastify" {
  interface FastifyInstance {
    /** Route-level `config.rateLimit` values; a route opts in with one of these. */
    rateLimitTiers: { readonly read: RateLimitTier; readonly write: RateLimitTier };
    /** The preHandler of the viewing routes. One budget across all of them. */
    limitViewing: preHandlerAsyncHookHandler;
  }
}

/**
 * `errorResponseBuilder` throws whatever it returns; the default returns an
 * `Error` with `statusCode` set, which is how the app's `setErrorHandler`
 * (mapping any 4xx to `{error, message}`) recognises it as a 429 rather than
 * an unclassified fault. Returning a plain object here — the tempting
 * shortcut, since `{error, message}` is already the target shape — throws
 * something with no `statusCode` at all, so the shared handler falls through
 * to its 500 branch and every rate-limited request would read as a server
 * fault instead of a 429.
 */
class RateLimited extends Error {
  readonly statusCode = 429;
  readonly code = "rate_limited";
  constructor() { super("too many requests"); }
}

const VIEWING_ANON_MAX = 120;

const MAPPED_IPV4_GROUPS = "0:0:0:0:0:ffff";

/**
 * The caller a limit counts. One IPv6 client usually holds a whole /64, so
 * counting full addresses would hand it a fresh budget on every request.
 */
export function addressKey(ip: string): string {
  const [address = ip] = ip.split("%");
  if (!isIPv6(address)) return ip;
  // The URL parser writes every IPv6 spelling in one form, in hex groups only.
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const [head = "", tail] = canonical.split("::");
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  if (groups.slice(0, 6).join(":") === MAPPED_IPV4_GROUPS) {
    return groups.slice(6)
      .flatMap((group) => {
        const value = Number.parseInt(group, 16);
        return [value >> 8, value & 0xff];
      })
      .join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/**
 * Registered with `global: false`, so a route is limited only when it opts in
 * via `config: { rateLimit: … }` — not by an exclusion list. `/api/events`
 * hijacks its reply for an SSE stream and must never be metered like a request,
 * `/api/health` and `/media/*` are meant to be hit freely, and neither is ever
 * touched here by construction rather than by remembering to skip it.
 */
export default fp(async function rateLimitPlugin(app: FastifyInstance, opts: { config: Config }) {
  const { rateLimit: cfg } = opts.config;

  await app.register(rateLimit, {
    global: false,
    // Auth resolves on `onRequest`; running the limiter on `preHandler` means
    // `request.apiKey` always exists by the time `keyGenerator` reads it.
    hook: "preHandler",
    timeWindow: cfg.windowMs,
    keyGenerator: (req: FastifyRequest) => req.apiKey?.id ?? `ip:${addressKey(req.ip)}`,
    errorResponseBuilder: () => new RateLimited(),
  });

  app.decorate("rateLimitTiers", {
    // A key present at all lifts a caller out of the anonymous tier — see
    // services/api-keys.ts on why there is no separate `read` scope for this.
    read: { max: (req: FastifyRequest) => (req.apiKey === null ? cfg.anonMax : cfg.keyMax), timeWindow: cfg.windowMs },
    write: { max: cfg.writeMax, timeWindow: cfg.windowMs },
  });

  // Built once: a route-level `config.rateLimit` would give every route its own budget.
  app.decorate("limitViewing", app.rateLimit({
    max: (req: FastifyRequest) => (req.apiKey !== null || isOwner(req) ? cfg.keyMax : VIEWING_ANON_MAX),
    timeWindow: MINUTE_MS,
    keyGenerator: (req: FastifyRequest) =>
      req.apiKey?.id ?? `${req.ownerSession ? "owner" : "ip"}:${addressKey(req.ip)}`,
  }));
}, { name: "rateLimit", dependencies: ["auth"] });
