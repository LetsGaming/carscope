import { test } from "node:test";
import assert from "node:assert/strict";
import { readListQuery, writeListQuery, type ListState } from "../../apps/web/src/lib/listQuery.ts";
import { listLoading, listReady } from "../../apps/web/src/lib/listReady.ts";

const defaults: ListState = { sort: "vsMedian", belowMedian: false, scope: "active", page: 1, searchId: null, carId: null };

test("the address brings the list back as it was", () => {
  const state: ListState = { sort: "price", belowMedian: true, scope: "all", page: 3, searchId: "s1", carId: "car-7" };
  assert.deepEqual(readListQuery(writeListQuery(state)), state);
  assert.deepEqual(writeListQuery(defaults), {});
});

test("the address keeps the sort by changes", () => {
  assert.equal(readListQuery({ sort: "changes" }).sort, "changes");
});

test("an unknown value in the address counts as the default", () => {
  assert.deepEqual(readListQuery({ sort: "toString", unter: "yes", zeitraum: "x", seite: "0", suche: "" }), defaults);
  for (const seite of ["-1", "2.5", "1e3", "abc", ["2", "3"], null]) {
    assert.equal(readListQuery({ seite }).page, 1);
  }
  assert.equal(readListQuery({ suche: ["a", "b"] }).searchId, null);
  assert.equal(readListQuery({ fahrzeug: ["a", "b"] }).carId, null);
  assert.equal(readListQuery({ fahrzeug: "" }).carId, null);
});

test("the scroll position waits for the list", async () => {
  const done = listLoading();
  let ready = false;
  const waiting = listReady().then(() => { ready = true; });
  await Promise.resolve();
  assert.equal(ready, false);
  done();
  await waiting;
  assert.equal(ready, true);
});
