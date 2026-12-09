import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGE_SIZE, pageCountOf, pageHolding, pageOf, withUndo } from "../../apps/web/src/lib/listPage.ts";

const cars = (n: number): string[] => Array.from({ length: n }, (_, i) => `car-${String(i)}`);
const names = (n: number, removed: string, at: number): string[] =>
  withUndo(cars(n), removed, at).map((e) => (e.removed ? `undo ${e.car}` : e.car));

test("the undo line stands where the removed car stood", () => {
  assert.deepEqual(names(3, "x", 1), ["car-0", "undo x", "car-1", "car-2"]);
  assert.deepEqual(names(2, "x", 2), ["car-0", "car-1", "undo x"]);
  assert.deepEqual(names(0, "x", 0), ["undo x"]);
  assert.equal(withUndo(cars(2), null, 1).length, 2);
});

test("a page that loses its only car keeps the undo line", () => {
  const lines = withUndo(cars(PAGE_SIZE), "x", PAGE_SIZE);
  assert.equal(pageCountOf(lines.length), 2);
  assert.deepEqual(pageOf(lines, 2), [{ car: "x", removed: true }]);
  assert.equal(pageHolding(PAGE_SIZE), 2);
  assert.equal(pageCountOf(0), 1);
});
