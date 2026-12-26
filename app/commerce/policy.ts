import type { z } from "zod";
import type { Limits, Profile, dish, restaurant } from "../validation.ts";
import { Problem } from "../problem.ts";

export type Dish = z.infer<typeof dish>;
export type Store = Omit<z.infer<typeof restaurant>, "description">;
const diets = ["jain", "veg", "eggetarian", "nonveg"] as const;
export function combine(...rules: Limits[]): Limits {
  const result: Limits = { exclude_allergens: [] };
  for (const r of rules) {
    if (
      r.diet &&
      diets.indexOf(r.diet) < diets.indexOf(result.diet ?? "nonveg")
    )
      result.diet = r.diet;
    result.exclude_allergens = [
      ...new Set([
        ...result.exclude_allergens!,
        ...(r.exclude_allergens ?? []),
      ]),
    ].sort();
    for (const key of ["max_total", "max_spice", "max_eta_minutes"] as const)
      if (r[key] !== undefined)
        result[key] = Math.min(result[key] ?? Infinity, r[key]);
    if (r.min_spice !== undefined)
      result.min_spice = Math.max(result.min_spice ?? 0, r.min_spice);
  }
  if ((result.min_spice ?? 0) > (result.max_spice ?? 5))
    throw new Problem(
      "INVALID_RANGE",
      "Check the minimum and maximum spice levels.",
    );
  return result;
}

export function effective(p: Profile, r: Limits) {
  return combine(r, {
    diet: p.diet,
    max_total: p.budget,
    exclude_allergens: p.allergens,
  });
}

export function travel(
  r: Pick<Store, "lat" | "lng">,
  p: { lat: number; lng: number },
) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((p.lat - r.lat) * rad) / 2) ** 2 +
    Math.cos(r.lat * rad) *
      Math.cos(p.lat * rad) *
      Math.sin(((p.lng - r.lng) * rad) / 2) ** 2;
  return Math.ceil(6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a))) * 3);
}

export function issue(
  d: Dish,
  r: Store,
  p: Profile,
  rule: Limits,
  minutes: number,
) {
  if (p.city !== r.city)
    return new Problem(
      "CITY_MISMATCH",
      "Choose a restaurant in your delivery city.",
    );
  if (!r.is_open)
    return new Problem("RESTAURANT_CLOSED", "The restaurant is closed.");
  if (
    !Array.isArray(d.allergens) ||
    rule.exclude_allergens?.some((a) => d.allergens.includes(a))
  )
    return new Problem(
      "ALLERGEN_CONFLICT",
      "This dish cannot meet your allergen exclusions.",
    );
  if (
    (rule.diet === "jain" && !d.jain_friendly) ||
    (["veg", "jain"].includes(rule.diet!) && d.veg_type !== "veg") ||
    (rule.diet === "eggetarian" && d.veg_type === "nonveg")
  )
    return new Problem("DIET_CONFLICT", "This dish conflicts with your diet.");
  if (
    d.spice_level < (rule.min_spice ?? 0) ||
    d.spice_level > (rule.max_spice ?? 5)
  )
    return new Problem(
      "SPICE_CONFLICT",
      "This dish is outside your spice range.",
    );
  if (minutes > (rule.max_eta_minutes ?? Infinity))
    return new Problem("ETA_CONFLICT", "The estimated delivery is too late.");
}
