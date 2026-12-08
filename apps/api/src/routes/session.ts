import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { Type } from "@sinclair/typebox";
import { MINUTE_MS } from "@carscope/core";
import { ErrorSchema } from "../schemas.ts";
import { Unauthorized } from "../errors.ts";
import { hasScope, SCOPE } from "../services/api-keys.ts";
import {
  newSessionToken, readSessionCookie, sessionHash, SESSION_COOKIE, SESSION_TTL_MS, verifyPassword,
} from "../services/sessions.ts";
import { addressKey } from "../plugins/rate-limit.ts";
import { MAX_OWNER_PASSWORD_LENGTH, type Config } from "../config.ts";

const LOGIN_LIMIT = { max: 5, timeWindow: 15 * MINUTE_MS } as const;

const session: FastifyPluginAsyncTypebox<{ config: Config }> = async (app, opts) => {
  const { ownerPassword, https } = opts.config;

  const cookie = (value: string, maxAgeSeconds: number): string =>
    `${SESSION_COOKIE}=${value}; Max-Age=${maxAgeSeconds}; Path=/; HttpOnly; SameSite=Strict${https ? "; Secure" : ""}`;

  app.get("/", {
    schema: { response: { 200: Type.Object({ owner: Type.Boolean(), loginAvailable: Type.Boolean() }) } },
  }, async (req) => ({
    owner: req.ownerSession || (req.apiKey !== null && hasScope(req.apiKey.scopes, SCOPE.write)),
    loginAvailable: ownerPassword !== null,
  }));

  app.post("/", {
    schema: {
      body: Type.Object({ password: Type.String({ maxLength: MAX_OWNER_PASSWORD_LENGTH }) }),
      response: { 204: Type.Null(), 401: ErrorSchema },
    },
    // By address even for a keyed caller: a key must not buy more password tries.
    config: { rateLimit: { ...LOGIN_LIMIT, keyGenerator: (req) => `ip:${addressKey(req.ip)}` } },
  }, async (req, reply) => {
    if (ownerPassword === null || !(await verifyPassword(req.body.password, ownerPassword))) {
      throw new Unauthorized("wrong password");
    }
    const now = Date.now();
    const token = newSessionToken();
    app.sessions.removeExpired(new Date(now).toISOString());
    app.sessions.insert(sessionHash(token, ownerPassword), new Date(now + SESSION_TTL_MS).toISOString());
    reply.code(204).header("set-cookie", cookie(token, SESSION_TTL_MS / 1000));
    return null;
  });

  app.delete("/", { schema: { response: { 204: Type.Null() } } }, async (req, reply) => {
    const token = readSessionCookie(req.headers.cookie);
    if (token !== null && ownerPassword !== null) app.sessions.remove(sessionHash(token, ownerPassword));
    reply.code(204).header("set-cookie", cookie("", 0));
    return null;
  });
};

export default session;
