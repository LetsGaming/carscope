import fp from "fastify-plugin";
import type { FastifyInstance, FastifyRequest, onRequestAsyncHookHandler } from "fastify";
import { hashToken, hasScope, parseScopes, SCOPE, type Scope } from "../services/api-keys.ts";
import { readSessionCookie, sessionHash } from "../services/sessions.ts";
import { Forbidden, Unauthorized } from "../errors.ts";
import type { Config } from "../config.ts";

export interface ApiKeyIdentity {
  readonly id: string;
  readonly prefix: string;
  readonly scopes: ReadonlySet<Scope>;
}

declare module "fastify" {
  interface FastifyRequest {
    /** Resolved once per request by the `onRequest` hook below; null when anonymous. */
    apiKey: ApiKeyIdentity | null;
    ownerSession: boolean;
  }
  interface FastifyInstance {
    /** An `onRequest` hook, so a refused caller's body is never read. */
    requireScope(scope: Scope): onRequestAsyncHookHandler;
  }
}

const BEARER_PREFIX = "Bearer ";
/** Another site cannot send a custom header without a CORS preflight, so a forged write lacks it. */
const OWNER_REQUEST_HEADER = "x-carscope-request";
const SAFE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD"]);

export function isOwner(req: FastifyRequest): boolean {
  return req.ownerSession || (req.apiKey !== null && hasScope(req.apiKey.scopes, SCOPE.write));
}

/** An owner session carries every scope; a key only the ones it was issued with. */
export function assertScope(req: FastifyRequest, scope: Scope): void {
  if (req.apiKey !== null && hasScope(req.apiKey.scopes, scope)) return;
  if (req.ownerSession) {
    if (SAFE_METHODS.has(req.method) || req.headers[OWNER_REQUEST_HEADER] !== undefined) return;
    throw new Forbidden(`a session write needs the ${OWNER_REQUEST_HEADER} header`);
  }
  if (req.apiKey === null) throw new Unauthorized();
  throw new Forbidden();
}

export function loginWarnings(config: Config): string[] {
  if (config.ownerPassword === null) return ["OWNER_PASSWORD is not set; nobody can log in"];
  if (config.trustProxy !== true) return [];
  return [
    "TRUST_PROXY=true lets a caller forge its address and bypass the login limit; "
    + "set TRUST_PROXY to the addresses or CIDR ranges of your reverse proxy",
  ];
}

/**
 * Resolves `Authorization: Bearer <token>` into `request.apiKey`, once per
 * request, before any route handler runs. A missing or unrecognised header
 * simply leaves `apiKey` null: anonymous access is for viewing, and everything
 * else sits behind `requireScope`.
 */
export default fp(async function auth(app: FastifyInstance, opts: { config: Config }) {
  app.decorateRequest("apiKey", null);
  app.decorateRequest("ownerSession", false);

  const { ownerPassword } = opts.config;
  for (const warning of loginWarnings(opts.config)) app.log.warn(warning);

  app.addHook("onRequest", async (req: FastifyRequest) => {
    if (ownerPassword === null) return;
    const token = readSessionCookie(req.headers.cookie);
    if (token === null) return;
    req.ownerSession = app.sessions.isLive(sessionHash(token, ownerPassword), new Date().toISOString());
  });

  app.addHook("onRequest", async (req: FastifyRequest) => {
    const header = req.headers.authorization;
    if (header === undefined || !header.startsWith(BEARER_PREFIX)) return;
    const token = header.slice(BEARER_PREFIX.length).trim();
    if (token === "") return;

    // An exact match on a unique hash column is the whole check: there is no
    // application-level comparison left to time, so no constant-time compare
    // and no dummy-lookup path is needed for the unknown-token case.
    const row = app.apiKeys.findByHash(hashToken(token));
    if (row === null) return;

    const now = new Date();
    if (row.revoked_at !== null || (row.expires_at !== null && Date.parse(row.expires_at) <= now.getTime())) {
      // Deliberately still anonymous rather than an error here: a revoked or
      // expired key falls back to the rate-limited anonymous tier instead of
      // failing the request outright, exactly like sending no key at all.
      return;
    }

    app.apiKeys.touch(row.id, now);
    req.apiKey = { id: row.id, prefix: row.prefix, scopes: parseScopes(row.scopes) };
  });

  app.decorate("requireScope", (scope: Scope): onRequestAsyncHookHandler =>
    async (req: FastifyRequest) => { assertScope(req, scope); });
}, { name: "auth", dependencies: ["storage"] });
