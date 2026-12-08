import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { Type } from "@sinclair/typebox";
import { HOUR_MS } from "@carscope/core";
import { ErrorSchema, IdParams, SearchBody, SearchSchema, toSearchDto } from "../schemas.ts";
import { NotFound } from "../errors.ts";
import { assertCriteriaValid, assertQueueOpen } from "../validation.ts";
import { transaction } from "../db/index.ts";
import { SCOPE } from "../services/api-keys.ts";
import { addressKey } from "../plugins/rate-limit.ts";

const SUBMIT_LIMIT = { max: 3, timeWindow: HOUR_MS } as const;
/** Far above any real search. A visitor's extra fields would otherwise be stored. */
const SUBMIT_BODY_BYTES = 4_096;

const submissions: FastifyPluginAsyncTypebox = async (app) => {
  const write = {
    onRequest: app.requireScope(SCOPE.write),
    config: { rateLimit: app.rateLimitTiers.write },
  };

  app.post("/", {
    // No response schema: the typed reply would demand a payload, and 202 has none.
    schema: { body: SearchBody },
    bodyLimit: SUBMIT_BODY_BYTES,
    config: { rateLimit: { ...SUBMIT_LIMIT, keyGenerator: (req) => `ip:${addressKey(req.ip)}` } },
  }, async (req, reply) => {
    assertCriteriaValid(req.body.criteria);
    assertQueueOpen(app.submissions.count());
    app.submissions.add(req.body.name, req.body.criteria);
    return reply.code(202).send();
  });

  app.get("/", {
    schema: { response: { 200: Type.Array(SearchSchema) } },
    onRequest: app.requireScope(SCOPE.write),
  }, async () => app.submissions.list().map((submission) => toSearchDto(submission, true)));

  app.post("/:id/accept", {
    schema: { params: IdParams, response: { 201: SearchSchema, 404: ErrorSchema } },
    ...write,
  }, async (req, reply) => {
    const search = transaction(app.db, () => {
      const submission = app.submissions.take(req.params.id);
      return submission === null ? null : app.searches.create(submission.name, submission.criteria);
    });
    if (search === null) throw new NotFound("submission");
    reply.code(201);
    return toSearchDto(search, true);
  });

  app.delete("/:id", {
    schema: { params: IdParams, response: { 204: Type.Null(), 404: ErrorSchema } },
    ...write,
  }, async (req, reply) => {
    if (app.submissions.take(req.params.id) === null) throw new NotFound("submission");
    reply.code(204);
    return null;
  });
};

export default submissions;
