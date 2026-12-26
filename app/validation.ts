import { z } from "zod";

export const city = z.enum([
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Chennai",
  "Hyderabad",
  "Pune",
]);
export const diet = z.enum(["jain", "veg", "eggetarian", "nonveg"]);
export const allergen = z.enum([
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
]);
const aliases: Record<string, string> = {
  peanuts: "peanut",
  tree_nuts: "tree_nut",
  eggs: "egg",
  soya: "soy",
  milk: "dairy",
};
export function canonical(name: string) {
  const raw = name.toLowerCase().trim().replace(/[ -]+/g, "_");
  return Object.hasOwn(aliases, raw) ? aliases[raw] : raw;
}
export const exclusions = z
  .array(z.string().max(40).transform(canonical).pipe(allergen))
  .max(20)
  .describe(
    "dairy, gluten, soy, peanut, tree_nut, egg or shellfish. Ask about ambiguous nuts.",
  );
export const money = z.int().min(1).max(100000);
export const quantity = z.int().min(1).max(99);
export const spice = z.int().min(0).max(5);
export const rating = z.number().min(0).max(5);
export const rid = z.string().regex(/^R[0-9]{3}$/);
export const did = z.string().regex(/^D[0-9]{4}$/);
export const lat = z.number().min(-90).max(90);
export const lng = z.number().min(-180).max(180);
export const profile = z
  .strictObject({
    city,
    diet,
    allergens: exclusions.default([]),
    budget: money.default(500),
    address: z.string().trim().max(150).default(""),
    lat: lat.nullable().default(null),
    lng: lng.nullable().default(null),
    personalization: z.boolean().default(true),
  })
  .refine(
    (p) => (p.lat === null) === (p.lng === null),
    "Both coordinates are required",
  );
export type Profile = z.infer<typeof profile>;
export const eta = z.int().min(1).max(1440);
export const constraints = z.strictObject({
  diet: diet.optional(),
  exclude_allergens: exclusions.optional(),
  max_total: money
    .optional()
    .describe("Inclusive whole basket in INR. Use 299 for under 300."),
  max_eta_minutes: eta.optional(),
  min_spice: spice.optional(),
  max_spice: spice.optional(),
});
export const removableLimits = [
  "all",
  "diet",
  "max_total",
  "max_eta_minutes",
  "spice",
  "allergen",
] as const;
export type Limits = z.infer<typeof constraints>;
const label = z.string().trim().min(1).max(160);
export const restaurant = z.strictObject({
  id: rid,
  name: label,
  city,
  cuisine: label,
  description: z.string().max(4000),
  lat,
  lng,
  rating,
  open_hours: z
    .string()
    .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$/),
  is_open: z.boolean(),
  price_band: z.int().min(1).max(4),
});
export const dish = z.strictObject({
  id: did,
  restaurant_id: rid,
  name: label,
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: spice,
  allergens: z.array(allergen),
  price: money,
  prep_minutes: eta,
  rating,
});
