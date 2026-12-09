import { test } from "node:test";
import assert from "node:assert/strict";
import { bandLabel, factorGap, hasPriceLine, historyGap } from "../../apps/web/src/lib/chartData.ts";
import { eur } from "../../apps/web/src/lib/format.ts";

test("open price rows say which side they collect", () => {
  assert.equal(bandLabel({ from: null, to: 8000, count: 1 }), `bis ${eur(8000)}`);
  assert.equal(bandLabel({ from: 56_000, to: null, count: 1 }), `ab ${eur(56_000)}`);
  assert.equal(bandLabel({ from: 8000, to: 12_000, count: 1 }), eur(8000));
});

test("a missing history says whether it is missing, thin or not yet computable", () => {
  assert.match(historyGap([]) ?? "", /fehlt/);
  assert.match(historyGap([{ reliable: false }, { reliable: false }]) ?? "", /zu dünn/);
  assert.match(historyGap([{ reliable: true }]) ?? "", /noch nicht berechenbar/);
  assert.equal(historyGap([{ reliable: false }, { reliable: true }]), null);
});

test("a car's price is drawn only when one portal has two points", () => {
  assert.equal(hasPriceLine([]), false);
  assert.equal(hasPriceLine([{ sourceId: "a" }, { sourceId: "b" }]), false);
  assert.equal(hasPriceLine([{ sourceId: "a" }, { sourceId: "b" }, { sourceId: "a" }]), true);
});

test("a difference too small to name is said in correct German", () => {
  assert.match(factorGap(3), /Fahrzeuge haben, ist der Unterschied zu klein, um ihn zu nennen\.$/);
});
