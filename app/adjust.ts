import type { Invoke } from "./turns.ts";
import type { Item } from "./tools.ts";
import type { Limits } from "./validation.ts";

type Filters = {
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  max_price?: number;
  min_rating?: number;
  min_restaurant_rating?: number;
  quantity?: number;
  [key: string]: unknown;
};
/** A verified dish that fits once one flexible limit is loosened. Nothing changes until the user agrees. */
export type Proposal = {
  question: string;
  /** Order constraints to loosen. Search-only limits travel in `search`. */
  patch: Limits;
  /** Search arguments with the limit moved to the dish's value, for a recomputed browse. */
  search: Filters;
  dish_id: string;
  quantity: number;
  version: number;
  browse: boolean;
};
type Spec = {
  drop: (search: Filters, rules: Limits) => void;
  gap: (i: Item) => number;
  scale: number;
  fix: (i: Item) => { patch: Limits; search: Filters };
  describe: (i: Item, gap: number) => string;
  action: (i: Item) => string;
};
const ceil10 = (n: number) => Math.ceil(n / 10) * 10;
const cost = (i: Item) =>
  "₹" + i.line_total + (i.quantity > 1 ? " for " + i.quantity : "");

// Allergens, diet, city and closed restaurants have no spec, so they are never loosened.
function spec(
  reason: string,
  a: Filters,
  r: Limits,
  budget: number,
): Spec | undefined {
  const eta = Math.min(
    a.max_eta_minutes ?? Infinity,
    r.max_eta_minutes ?? Infinity,
  );
  const total = Math.min(r.max_total ?? budget, budget);
  const low = Math.max(a.min_spice ?? 0, r.min_spice ?? 0);
  const high = Math.min(a.max_spice ?? 5, r.max_spice ?? 5);
  if (reason === "eta" && eta !== Infinity)
    return {
      drop: (s, l) => {
        delete s.max_eta_minutes;
        delete l.max_eta_minutes;
      },
      gap: (i) => i.eta_minutes - eta,
      scale: eta,
      fix: (i) => ({
        patch: { max_eta_minutes: i.eta_minutes },
        search: { max_eta_minutes: i.eta_minutes },
      }),
      describe: (i, g) =>
        `arrives in ${i.eta_minutes} min, ${g} min after your ${eta}-minute limit, for ${cost(i)}`,
      action: (i) => `Allow ${i.eta_minutes} minutes`,
    };
  // The profile budget itself is never raised from chat.
  if (reason === "budget" && total < budget)
    return {
      drop: (_, l) => {
        delete l.max_total;
      },
      gap: (i) => i.line_total - total,
      scale: total,
      fix: (i) => ({
        patch: { max_total: Math.min(ceil10(i.line_total), budget) },
        search: {},
      }),
      describe: (i, g) =>
        `costs ${cost(i)}, ₹${g} over your ₹${total} limit, and arrives in ${i.eta_minutes} min`,
      action: (i) =>
        `Raise this order’s limit to ₹${Math.min(ceil10(i.line_total), budget)}`,
    };
  if (reason === "price" && a.max_price !== undefined) {
    const max = a.max_price;
    return {
      drop: (s) => {
        delete s.max_price;
      },
      gap: (i) => i.unit_price - max,
      scale: max,
      fix: (i) => ({ patch: {}, search: { max_price: i.unit_price } }),
      describe: (i, g) =>
        `costs ₹${i.unit_price} each, ₹${g} over your ₹${max} per-dish limit, and arrives in ${i.eta_minutes} min`,
      action: (i) => `Allow ₹${i.unit_price} per dish`,
    };
  }
  if (reason === "spice" && (low > 0 || high < 5))
    return {
      drop: (s, l) => {
        for (const o of [s, l]) {
          delete o.min_spice;
          delete o.max_spice;
        }
      },
      gap: (i) =>
        i.spice_level < low
          ? low - i.spice_level
          : Math.max(0, i.spice_level - high),
      scale: 5,
      fix: (i) => {
        const side =
          i.spice_level < low
            ? { min_spice: i.spice_level }
            : { max_spice: i.spice_level };
        return { patch: side, search: side };
      },
      describe: (i, g) =>
        `is spice ${i.spice_level}/5, ${g} ${i.spice_level < low ? "below" : "above"} the ${i.spice_level < low ? low : high}/5 you asked for, at ${cost(i)} and ${i.eta_minutes} min`,
      action: (i) => `Accept spice ${i.spice_level}/5`,
    };
  if (
    reason === "rating" &&
    (a.min_rating !== undefined || a.min_restaurant_rating !== undefined)
  )
    return {
      drop: (s) => {
        delete s.min_rating;
        delete s.min_restaurant_rating;
      },
      gap: (i) =>
        Math.max(
          (a.min_rating ?? 0) - i.rating,
          (a.min_restaurant_rating ?? 0) - i.restaurant.rating,
        ),
      scale: 5,
      fix: (i) => ({
        patch: {},
        search: {
          ...(a.min_rating !== undefined && {
            min_rating: Math.min(a.min_rating, i.rating),
          }),
          ...(a.min_restaurant_rating !== undefined && {
            min_restaurant_rating: Math.min(
              a.min_restaurant_rating,
              i.restaurant.rating,
            ),
          }),
        },
      }),
      describe: (i) =>
        `is rated ${i.rating} at a ${i.restaurant.rating} restaurant, below the minimum you asked for, at ${cost(i)} and ${i.eta_minutes} min`,
      action: () => "Accept these ratings",
    };
}

/**
 * Loosens one flexible limit at a time, using real searches with every other rule intact,
 * and proposes the dish that needs the smallest change.
 */
export async function propose(
  invoke: Invoke,
  name: "search_restaurants" | "get_menu",
  args: Filters,
  rules: Limits,
  reasons: string[],
  context: { budget: number; browse: boolean; version: number },
): Promise<Proposal | undefined> {
  const base = { ...args };
  delete base.limit;
  delete base.cursor;
  delete base.order_constraints;
  let best: { s: Spec; item: Item; gap: number } | undefined;
  for (const reason of ["eta", "budget", "price", "spice", "rating"]) {
    if (!reasons.includes(reason)) continue;
    const s = spec(reason, base, rules, context.budget);
    if (!s) continue;
    const search = { ...base },
      loose = { ...rules };
    s.drop(search, loose);
    const found = await invoke(name, {
      ...search,
      limit: 50,
      order_constraints: loose,
    });
    for (const item of found.items) {
      const gap = s.gap(item);
      if (gap > 0 && (!best || gap / s.scale < best.gap / best.s.scale))
        best = { s, item, gap };
    }
  }
  if (!best) return;
  const { s, item: i, gap } = best;
  const fix = s.fix(i);
  const shown = Number.isInteger(gap) ? gap : Number(gap.toFixed(1));
  return {
    question: `Closest verified option: ${i.name} at ${i.restaurant.name} ${s.describe(i, shown)}. ${s.action(i)} ${context.browse ? "and show the options?" : "and add it?"}`,
    patch: fix.patch,
    search: { ...base, ...fix.search },
    dish_id: i.dish_id,
    quantity: i.quantity,
    version: context.version,
    browse: context.browse,
  };
}
