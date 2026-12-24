import { BODY, FUEL, GEARBOX, SELLER, type Criteria, type Range } from "@carscope/core";

const NUMBER = new Intl.NumberFormat("de-DE");

export const FUEL_LABELS: Readonly<Record<string, string>> = {
  [FUEL.petrol]: "Benzin",
  [FUEL.diesel]: "Diesel",
  [FUEL.electric]: "Elektro",
  [FUEL.hybrid]: "Hybrid",
  [FUEL.lpg]: "Autogas",
  [FUEL.cng]: "Erdgas",
};
export const GEARBOX_LABELS: Readonly<Record<string, string>> = {
  [GEARBOX.manual]: "Schaltung",
  [GEARBOX.automatic]: "Automatik",
};
export const SELLER_LABELS: Readonly<Record<string, string>> = {
  [SELLER.private]: "Privat",
  [SELLER.dealer]: "Händler",
};

const BODY_LABELS: Readonly<Record<string, string>> = {
  [BODY.sedan]: "Limousine",
  [BODY.coupe]: "Coupé",
  [BODY.wagon]: "Kombi",
  [BODY.hatchback]: "Schrägheck",
  [BODY.convertible]: "Cabrio",
  [BODY.suv]: "SUV",
  [BODY.van]: "Van",
  [BODY.other]: "andere Bauform",
};

function area({ postalCode, radiusKm }: Criteria): string | null {
  if (postalCode) return `${radiusKm === null ? "PLZ" : `${String(radiusKm)} km um`} ${postalCode}`;
  return radiusKm === null ? null : `Umkreis ${String(radiusKm)} km ohne PLZ`;
}

function range({ min, max }: Range, unit: string, format = (n: number) => NUMBER.format(n)): string | null {
  const suffix = unit === "" ? "" : ` ${unit}`;
  if (min !== null && max !== null) return min === max ? `${format(min)}${suffix}` : `${format(min)}–${format(max)}${suffix}`;
  if (min !== null) return `ab ${format(min)}${suffix}`;
  if (max !== null) return `bis ${format(max)}${suffix}`;
  return null;
}

/** The criteria in one line, shown while the form is closed. */
export function criteriaSummary(c: Criteria): string {
  const year = range(c.registrationYear, "", String);
  return [
    c.markets.length === 0 ? "alle Länder" : c.markets.join(" "),
    range(c.priceEur, "€"),
    range(c.mileageKm, "km"),
    year === null ? null : `EZ ${year}`,
    range(c.powerPs, "PS"),
    c.fuel === null ? null : FUEL_LABELS[c.fuel],
    c.gearbox === null ? null : GEARBOX_LABELS[c.gearbox],
    c.sellerType === null ? null : SELLER_LABELS[c.sellerType],
    c.bodyStyle === null ? null : BODY_LABELS[c.bodyStyle],
    c.excludeDamaged ? "ohne Unfallwagen" : null,
    area(c),
  ].filter((part): part is string => Boolean(part)).join(", ");
}
