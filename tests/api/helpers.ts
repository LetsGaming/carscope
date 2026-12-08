import type { FastifyInstance } from "fastify";
import { issueKey, scopesToColumn, SCOPE } from "../../apps/api/src/services/api-keys.ts";

export function ownerHeaders(app: FastifyInstance): { authorization: string } {
  const issued = issueKey();
  app.apiKeys.insert({
    prefix: issued.prefix, tokenHash: issued.tokenHash, label: "test", scopes: scopesToColumn([SCOPE.admin]), expiresAt: null,
  });
  return { authorization: `Bearer ${issued.token}` };
}

export interface Run {
  sourceId: string; status: string; created: number;
  merged: number; photos: number; note: string | null;
}

/** Collection is a background job, so tests wait for it rather than the response. */
export async function finish(app: FastifyInstance): Promise<Run[]> {
  await app.collectionIdle();
  return app.currentJob()?.runs.map((r) => ({ ...r })) ?? [];
}
