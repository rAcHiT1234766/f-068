import {
  input,
  type Invoke,
  type Item,
  type Result,
} from "../commerce/tools.ts";
import type { Limits, Profile } from "../validation.ts";
import { combine } from "../commerce/policy.ts";
import { generic } from "./language.ts";
import { propose, type Proposal } from "./adjust.ts";
import { clockTime, mealClock, named } from "./meals.ts";
import { meal, rank, suits } from "../../shared/meals.ts";

// Limits a user may loosen, versus safety blocks that are never relaxed.
const relaxable: string[] = ["spice", "eta", "budget", "price", "rating"];
const unsafe = new Set(["allergen", "allergen_unknown", "diet"]);

type SearchContext = {
  message: string;
  profile: Profile;
  cart: { version: number };
  browse: boolean;
  invoke: Invoke;
  say: (text: string) => void;
};
type SearchOutcome =
  | {
      kind: "matches";
      items: Item[];
      rules: Limits;
      location_source: Result<"search_restaurants">["location_source"];
    }
  | { kind: "done"; items: Item[]; rules: Limits; adjust?: Proposal };

// Only eligible results go back to the model. A blocked search ends the
// planning round with a verified alternative or a request for a decision.
export async function planSearch(
  ctx: SearchContext,
  name: "search_restaurants" | "get_menu",
  raw: unknown,
  current: Limits,
): Promise<SearchOutcome> {
  const { invoke, say } = ctx;
  let filters = input[name].parse(raw);
  const rules = combine(
    current,
    filters.order_constraints ?? {},
    {
      diet: filters.diet,
      exclude_allergens: filters.exclude_allergens,
      min_spice: filters.min_spice,
      max_spice: filters.max_spice,
      max_eta_minutes: filters.max_eta_minutes,
    },
    {
      diet: filters.jain_friendly
        ? "jain"
        : filters.veg_only
          ? "veg"
          : undefined,
    },
  );
  // An open-ended search fetches more eligible dishes so the meal time can order them.
  const open = (x: typeof filters) =>
    name === "search_restaurants" &&
    !x.query &&
    !x.restaurant_name &&
    !x.cuisine;
  let result = await invoke(name, {
    ...filters,
    limit: open(filters) ? 25 : 3,
    order_constraints: rules,
  });
  // A meal word such as "lunch" names no dish. When the text matched
  // nothing, search again without it; every rule still applies.
  if (
    !result.items.length &&
    result.blocked?.matched === 0 &&
    filters.query &&
    generic(filters.query, rules.diet)
  ) {
    filters = { ...filters, query: undefined };
    result = await invoke(name, {
      ...filters,
      limit: 25,
      order_constraints: rules,
    });
  }
  let items = result.items;
  if (open(filters) && items.length) {
    const asked = named(ctx.message),
      now = mealClock.now(),
      when = asked ?? meal(now);
    const ranked = rank(items, when);
    if (ranked[0].dish_id !== items[0].dish_id)
      say(
        asked
          ? `${when[0].toUpperCase() + when.slice(1)} dishes come first. `
          : `It’s ${clockTime(now)} in ${ctx.profile.city}, so ${when} dishes come first. `,
      );
    // Live, the model sometimes skipped the ranked first dish, so an order turn
    // chooses only among dishes that suit the meal when any do.
    const fitting = ranked.filter((i) => suits(i, when));
    items = (ctx.browse || !fitting.length ? ranked : fitting).slice(0, 3);
  }

  if (items.length)
    return {
      kind: "matches",
      items,
      rules,
      location_source: result.location_source,
    };
  const reasons = result.blocked?.reasons ?? [];
  if (reasons.some((r) => relaxable.includes(r))) {
    // Show one verified dish and the exact change it needs; apply nothing yet.
    const adjust = await propose(invoke, name, filters, rules, reasons, {
      budget: ctx.profile.budget,
      browse: ctx.browse,
      version: ctx.cart.version,
    });
    if (adjust) {
      say(result.message + " " + adjust.question);
      return { kind: "done", items, rules, adjust };
    }
    if (!reasons.some((r) => unsafe.has(r))) {
      say(result.message + " Would you like to change one of these limits?");
      return { kind: "done", items, rules };
    }
  }
  // A request for ideas can include other dishes under the same filters.
  // Never broaden a request to order a specific dish.
  if (ctx.browse && filters.query && result.blocked?.matched === 0) {
    const alternatives = await invoke(name, {
      ...filters,
      query: undefined,
      cursor: 0,
      limit: 3,
      order_constraints: rules,
    });
    if (alternatives.items.length) {
      say(
        result.message +
          " These are different dishes within your limits. Your cart is unchanged.",
      );
      return { kind: "done", items: alternatives.items, rules };
    }
  }
  // Safety blocks are never relaxed; offer verified safe dishes instead.
  const text = Boolean(filters.query || filters.restaurant_name);
  const tries = new Set<string | undefined>();
  if (name === "search_restaurants" && reasons.some((r) => unsafe.has(r))) {
    if (text)
      tries.add(filters.cuisine ?? result.blocked?.cuisine ?? undefined);
    if (text || filters.cuisine) tries.add(undefined);
  }
  for (const cuisine of tries) {
    const offers = (
      await invoke("search_restaurants", {
        ...filters,
        query: undefined,
        restaurant_name: undefined,
        cuisine,
        limit: 3,
        order_constraints: rules,
      })
    ).items;
    if (!offers.length) continue;
    say(
      result.message +
        " These meet your restrictions instead: " +
        offers
          .map(
            (i) =>
              `${i.name} at ${i.restaurant.name} (₹${i.line_total}, ${i.eta_minutes} min)`,
          )
          .join("; ") +
        ". Would you like one of them?",
    );
    return { kind: "done", items: offers, rules };
  }
  say(result.message + " Would you like to try a different dish?");
  return { kind: "done", items, rules };
}
