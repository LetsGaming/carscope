import type { EditableCriteria } from "./types.ts";

/** An emptied input holds "" and a re-ticked country moves to the end: neither is an edit. */
function canonical(value: unknown): unknown {
  if (value === "") return null;
  if (Array.isArray(value)) return value.map(canonical).sort();
  if (typeof value !== "object" || value === null) return value;
  return Object.entries(value)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => [key, canonical(entry)]);
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

export const sameCriteria = (a: EditableCriteria, b: EditableCriteria): boolean => same(a, b);

/**
 * The form after its search was read again. `base` is what the form was filled
 * from. An edited form stays, except for a location it did not change: visitors
 * are not told the stored one, so it differs between the two readings.
 */
export function rebaseCriteria(
  form: EditableCriteria, base: EditableCriteria, fresh: EditableCriteria,
): EditableCriteria {
  if (sameCriteria(form, base)) return fresh;
  return {
    ...form,
    postalCode: same(form.postalCode, base.postalCode) ? fresh.postalCode : form.postalCode,
    radiusKm: same(form.radiusKm, base.radiusKm) ? fresh.radiusKm : form.radiusKm,
  };
}
