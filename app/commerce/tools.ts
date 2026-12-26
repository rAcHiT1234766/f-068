import { z } from "zod";
import {
  city,
  diet,
  allergen,
  exclusions,
  quantity,
  spice,
  money,
  eta,
  rating,
  did,
  rid,
  constraints,
  restaurant,
  dish,
} from "../validation.ts";

const text = z.string().trim().min(1).max(120);
const version = z.int().nonnegative();
const request_id = text
  .optional()
  .describe(
    "Unique per change. Reuse only for recovery of the identical request.",
  );
const expected_version = version
  .optional()
  .describe("Version returned by view_cart");
const order_constraints = constraints
  .optional()
  .describe(
    "Temporary restrictions for this basket. Saved profile restrictions always apply.",
  );
const confirmation_id = text.describe(
  "Secret returned by the latest preview for this basket.",
);
const order_id = z.uuid();
const filters = {
  query: text
    .optional()
    .describe("Dish name, restaurant name or cuisine fragment"),
  cuisine: text.optional(),
  restaurant_name: text.optional(),
  diet: diet.optional(),
  veg_only: z.boolean().optional(),
  jain_friendly: z.boolean().optional(),
  exclude_allergens: exclusions.optional(),
  min_spice: spice.optional(),
  max_spice: spice.optional(),
  max_price: money.optional().describe("Inclusive unit price in rupees"),
  min_rating: rating.optional().describe("Minimum dish rating"),
  min_restaurant_rating: rating.optional(),
  max_eta_minutes: eta.optional(),
  quantity: quantity
    .default(1)
    .describe(
      "Servings wanted, e.g. 2 for 'for two'. Price limits apply to unit price × quantity.",
    ),
  limit: z.int().min(1).max(50).default(5),
  cursor: z.int().min(0).max(3000).default(0),
  order_constraints,
};
export const input = {
  search_restaurants: z.strictObject({ city: city.optional(), ...filters }),
  get_menu: z.strictObject({
    restaurant_id: rid,
    ...filters,
    limit: filters.limit.removeDefault().default(25),
  }),
  view_cart: z.strictObject({}),
  add_to_cart: z.strictObject({
    operation: z.enum(["add", "set", "remove", "clear", "swap"]).default("add"),
    dish_id: did
      .optional()
      .describe("New dish for swap. Required except on clear."),
    quantity: quantity
      .optional()
      .describe("Add defaults to one. Swap preserves the previous quantity."),
    replace_dish_id: did.optional().describe("Old line for swap only"),
    expected_version,
    order_constraints,
    request_id,
  }),
  preview_order: z.strictObject({
    expected_version,
    acknowledge_confirmation_id: confirmation_id
      .optional()
      .describe("Only after separate first approval on totals above INR 2000"),
  }),
  place_order: z.strictObject({ confirmation_id, request_id }),
  track_order: z.strictObject({ order_id }),
  cancel_order: z.strictObject({
    order_id,
    reason: text.optional(),
    request_id,
  }),
};
const store = restaurant.omit({ description: true, lat: true, lng: true });
const item = dish.omit({ id: true, price: true }).extend({
  dish_id: did,
  unit_price: money,
  quantity,
  line_total: z.int(),
  eta_minutes: z.int(),
  restaurant: store,
});
const source = z.enum(["city_estimate", "coordinates"]);
const results = z.strictObject({
  items: z.array(item),
  restaurants: z.array(store.extend({ dish_ids: z.array(did) })),
  next_cursor: z.int().nullable(),
  message: z.string(),
  location_source: source,
  blocked: z
    .strictObject({
      matched: z.int().min(0),
      reasons: z.array(
        z.enum([
          "allergen",
          "allergen_unknown",
          "diet",
          "closed",
          "spice",
          "eta",
          "budget",
          "price",
          "rating",
        ]),
      ),
      cuisine: z.string().nullable(),
    })
    .optional()
    .describe(
      "When nothing is eligible: dishes matching the text filters, why each was excluded, and their most common cuisine",
    ),
});
const restrictions = constraints.extend({
  exclude_allergens: z.array(allergen),
});
export const cartSchema = z.strictObject({
  version,
  items: z.array(item),
  restaurant_id: rid.nullable(),
  subtotal: z.int(),
  fees: z.int(),
  total: z.int(),
  eta_minutes: z.int(),
  budget: z.int(),
  headroom: z.int(),
  location_source: source,
  order_constraints: restrictions,
  issues: z.array(z.string()),
});
const snapshot = cartSchema.extend({ destination: z.string(), city });
const preview = snapshot.extend({
  stage: z.int(),
  confirmation_id: z.string(),
  expires_at: z.string(),
  question: z.string(),
});
const order = z.strictObject({
  order_id,
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  placed_at: z.string(),
  updated_at: z.string(),
  can_cancel: z.boolean(),
  total: z.int(),
  eta_minutes: z.int(),
  receipt: snapshot,
});
export const output = {
  search_restaurants: results,
  get_menu: results,
  add_to_cart: cartSchema,
  view_cart: cartSchema,
  preview_order: preview,
  place_order: order,
  track_order: order,
  cancel_order: order,
};
export type Tool = keyof typeof input;
export type Args<K extends Tool> = z.infer<(typeof input)[K]>;
export type Result<K extends Tool> = z.infer<(typeof output)[K]>;
export type Invoke = <T extends Tool>(
  name: T,
  args: Record<string, unknown>,
) => Promise<Result<T>>;
export type Item = z.infer<typeof item>;
export type Cart = z.infer<typeof cartSchema>;
export type Receipt = z.infer<typeof snapshot>;
export const descriptions: Record<Tool, string> = {
  search_restaurants:
    "Find open restaurants by qualifying dishes, sorted by rating, ETA, unit price and dish ID. Read only.",
  get_menu:
    "List matching eligible dishes at a restaurant, including listed allergens. Closed restaurants have no eligible items.",
  view_cart: "Read current basket, version, restrictions, charges and issues.",
  add_to_cart:
    "Add increments a dish. Set assigns its total quantity. Remove deletes a line. Clear empties all. Swap replaces replace_dish_id with dish_id atomically. One restaurant per cart.",
  preview_order:
    "Reprice cart and present the exact amount and question before waiting for separate approval. Above 2000 INR, acknowledge the first preview only after approval and ask again.",
  place_order:
    "Place the unchanged simulated order only after human approval of the latest final preview.",
  track_order:
    "Read delivery progress and whether cancellation is still possible.",
  cancel_order:
    "Cancel your simulated PLACED or ACCEPTED order after an explicit cancellation request.",
};
