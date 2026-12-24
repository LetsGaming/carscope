import { test } from "node:test";
import assert from "node:assert/strict";
import { psToWatt } from "@carscope/core";
import { carFigures } from "../../apps/web/src/lib/carFigures.ts";

const plain = (text: string): string => text.replaceAll(/\s/g, " ");

test("a car states its figures with quiet units", () => {
  const parts = carFigures({ firstRegistration: "1998-08", mileageKm: 145_000, powerW: psToWatt(280), gearbox: "manual" });
  assert.deepEqual(parts.map((p) => plain([p.lead, p.figure, p.unit].filter(Boolean).join(" "))), ["EZ 08/98", "145.000 km", "280 PS", "Schaltung"]);
});

test("a missing mileage is said, missing power and gearbox are left out", () => {
  const parts = carFigures({ firstRegistration: null, mileageKm: null, powerW: null, gearbox: null });
  assert.deepEqual(parts.map((p) => p.unit).filter(Boolean), ["km nicht angegeben"]);
  assert.equal(parts.length, 2);
});
