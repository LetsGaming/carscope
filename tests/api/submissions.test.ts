import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { EMPTY_CRITERIA, MARKETS, type Criteria } from "@carscope/core";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { ownerHeaders } from "./helpers.ts";

const CRITERIA: Criteria = { ...EMPTY_CRITERIA, make: "Nissan", model: "Skyline" };

async function start(t: TestContext): Promise<FastifyInstance> {
  const app = await build({
    config: loadConfig({
      DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", COLLECT_ENABLED_SOURCES: "mock", COLLECT_BROWSER: "never",
    }),
    withScheduler: false,
  });
  t.after(() => app.close());
  return app;
}

const submit = (app: FastifyInstance, criteria: unknown = CRITERIA, remoteAddress = "192.0.2.1") =>
  app.inject({ method: "POST", url: "/api/submissions", payload: { name: "Skyline", criteria }, remoteAddress });

async function queue(app: FastifyInstance): Promise<{ id: string; name: string }[]> {
  const res = await app.inject({ url: "/api/submissions", headers: ownerHeaders(app) });
  assert.equal(res.statusCode, 200);
  return res.json();
}

async function submitted(app: FastifyInstance): Promise<string> {
  assert.equal((await submit(app)).statusCode, 202);
  return (await queue(app))[0]?.id ?? "";
}

const accept = (app: FastifyInstance, id: string) =>
  app.inject({ method: "POST", url: `/api/submissions/${id}/accept`, headers: ownerHeaders(app) });

test("a submission waits in the queue and nowhere else", async (t) => {
  const app = await start(t);
  const res = await submit(app);
  assert.equal(res.statusCode, 202);
  assert.equal(res.body, "");

  assert.deepEqual((await queue(app)).map((s) => s.name), ["Skyline"]);
  assert.deepEqual((await app.inject({ url: "/api/searches" })).json(), []);
  assert.deepEqual((await app.inject({ url: "/api/public/v1/searches" })).json(), []);
  assert.deepEqual(app.searches.list(), [], "the scheduler reads this list");
});

test("accepting moves it to the saved searches, and only once", async (t) => {
  const app = await start(t);
  const id = await submitted(app);

  const first = await accept(app, id);
  assert.equal(first.statusCode, 201);
  assert.equal(first.json<{ name: string }>().name, "Skyline");
  assert.equal((await accept(app, id)).statusCode, 404);
  assert.equal(app.searches.list().length, 1);
  assert.deepEqual(app.searches.list()[0]?.criteria, CRITERIA);
  assert.deepEqual(await queue(app), []);
});

test("rejecting removes it", async (t) => {
  const app = await start(t);
  const id = await submitted(app);
  const reject = () => app.inject({ method: "DELETE", url: `/api/submissions/${id}`, headers: ownerHeaders(app) });

  assert.equal((await reject()).statusCode, 204);
  assert.equal((await reject()).statusCode, 404);
  assert.deepEqual(await queue(app), []);
  assert.deepEqual(app.searches.list(), []);
});

test("a visitor cannot read, accept or reject the queue", async (t) => {
  const app = await start(t);
  const id = await submitted(app);
  assert.equal((await app.inject({ url: "/api/submissions" })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url: `/api/submissions/${id}/accept` })).statusCode, 401);
  assert.equal((await app.inject({ method: "DELETE", url: `/api/submissions/${id}` })).statusCode, 401);
  assert.equal((await queue(app)).length, 1);
});

test("the fourth submission in an hour from one address is 429", async (t) => {
  const app = await start(t);
  for (let i = 1; i <= 3; i += 1) {
    assert.equal((await submit(app, CRITERIA, `2001:db8::${i}`)).statusCode, 202);
  }
  assert.equal((await submit(app, CRITERIA, "2001:db8::4")).statusCode, 429);
  assert.equal((await submit(app, CRITERIA, "192.0.2.2")).statusCode, 202);
});

test("the twenty-first waiting submission is 429", async (t) => {
  const app = await start(t);
  for (let i = 1; i <= 20; i += 1) {
    assert.equal((await submit(app, CRITERIA, `192.0.2.${i}`)).statusCode, 202, String(i));
  }
  assert.equal((await submit(app, CRITERIA, "192.0.2.21")).statusCode, 429);
  assert.equal((await queue(app)).length, 20);
});

test("a submission that no search could be is refused", async (t) => {
  const app = await start(t);
  const refused: readonly unknown[] = [
    { ...CRITERIA, priceEur: { min: 2, max: 1 } },
    { ...CRITERIA, text: "a b c d e f g" },
    { ...CRITERIA, markets: Array(MARKETS.length + 1).fill(MARKETS[0]) },
  ];
  for (const [i, criteria] of refused.entries()) {
    assert.equal((await submit(app, criteria, `192.0.2.${i + 1}`)).statusCode, 400, String(i));
  }
  const padded = await submit(app, { ...CRITERIA, extra: "x".repeat(10_000) }, "192.0.2.9");
  assert.equal(padded.statusCode, 413);
  assert.deepEqual(await queue(app), []);
});
