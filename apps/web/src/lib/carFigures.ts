import { num, registration, wattToPs } from "./format.ts";

export interface Figure {
  readonly lead: string;
  readonly figure: string;
  readonly unit: string;
}

interface Stated {
  readonly firstRegistration: string | null;
  readonly mileageKm: number | null;
  readonly powerW: number | null;
  readonly gearbox: string | null;
}

/** The figure is what the eye compares from car to car; its unit stays quiet. */
export function carFigures(car: Stated): Figure[] {
  return [
    { lead: "EZ", figure: registration(car.firstRegistration), unit: "" },
    car.mileageKm === null ? { lead: "", figure: "", unit: "km nicht angegeben" } : { lead: "", figure: num(car.mileageKm), unit: "km" },
    car.powerW === null ? null : { lead: "", figure: String(wattToPs(car.powerW)), unit: "PS" },
    car.gearbox === null ? null : { lead: "", figure: car.gearbox === "manual" ? "Schaltung" : "Automatik", unit: "" },
  ].filter((part) => part !== null);
}
