import type { Item } from "./tools.ts";
import type { Invoke } from "./turns.ts";
import type { Limits } from "./validation.ts";

// Only complete questions about the current picks take this short path.
// A new dish, constraint or instruction needs the full conversation planner.
export function followUp(message: string) {
  const q = message
    .toLowerCase()
    .trim()
    .replace(/[?!.।]+$/u, "")
    .trim();
  if (
    /^(?:please )?compare(?: (?:these|them|the options|these dishes|these options|the picks|all three|both))?(?: please)?$/.test(
      q,
    )
  )
    return "compare";
  if (
    /^(?:(?:which|what)(?: one)? (?:is |arrives |gets here )?(?:the )?)?(?:fastest|faster|quickest|soonest|fastest delivery)$/.test(
      q,
    )
  )
    return "fastest";
  if (
    /^(?:which|what)(?: one)? (?:is (?:the )?(?:cheaper|cheapest|least expensive)|costs (?:less|the least))$/.test(
      q,
    )
  )
    return "cheapest";
  if (
    /^(?:show (?:me )?|find (?:me )?|any )?(?:cheaper(?: options| dishes| alternatives)?|something cheaper|spend less)$/.test(
      q,
    )
  )
    return "cheaper";
}
type Question = NonNullable<ReturnType<typeof followUp>>;
export type PickAnswer = Question | "minimum";

export type Search = {
  tool: "search_restaurants" | "get_menu";
  query?: string;
  cuisine?: string;
  restaurant_name?: string;
  restaurant_id?: string;
  quantity?: number;
  max_price?: number;
  min_rating?: number;
  min_restaurant_rating?: number;
};

function summary(items: Item[], question: Question) {
  const price = Math.min(...items.map((i) => i.line_total));
  const eta = Math.min(...items.map((i) => i.eta_minutes));
  const low = items.filter((i) => i.line_total === price);
  const fast = items.filter((i) => i.eta_minutes === eta);
  const name = (i: Item) =>
    items.some((other) => other !== i && other.name === i.name)
      ? i.name + " from " + i.restaurant.name
      : i.name;
  const cost =
    low.length === items.length
      ? `All picks cost ₹${price} each.`
      : low.map(name).join(" and ") +
        (low.length > 1 ? " tie" : " costs the least") +
        ` at ₹${price}.`;
  const time =
    fast.length === items.length
      ? `All have the same estimate of ${eta} minutes.`
      : fast.map(name).join(" and ") +
        (fast.length > 1 ? " tie for fastest" : " is fastest") +
        ` at about ${eta} minutes.`;
  if (question === "fastest") return time;
  if (question === "cheapest") return cost;
  if (low.length === 1 && fast.length === 1 && low[0] === fast[0])
    return `${name(low[0])} is both the cheapest and the fastest at ₹${price} and about ${eta} minutes.`;
  return cost + " " + time;
}

/** Recheck every pick at today's price, including the original serving count.
 * These calls are read-only. A lower price is a search filter, never a new limit. */
export async function answerPicks(
  question: Question,
  previous: Item[],
  search: Search | undefined,
  rules: Limits,
  invoke: Invoke,
) {
  const items: Item[] = [];
  if (!previous.length)
    return {
      items,
      text: "Ask me for dish suggestions first, then I can compare them.",
    };
  for (const pick of previous) {
    const menu = await invoke("get_menu", {
      restaurant_id: pick.restaurant_id,
      query: pick.name,
      quantity: pick.quantity,
      min_rating: search?.min_rating,
      min_restaurant_rating: search?.min_restaurant_rating,
      max_price: search?.max_price,
      order_constraints: rules,
      limit: 50,
    });
    const current = menu.items.find((i) => i.dish_id === pick.dish_id);
    if (current) items.push(current);
  }
  if (!items.length)
    return {
      items,
      text: "Those picks are no longer available under your current limits. Ask me for new suggestions.",
    };
  if (question !== "cheaper")
    return {
      items,
      text:
        items.length === 1
          ? "Only one pick is available under your current limits. Ask me for more options to compare."
          : summary(items, question),
    };

  const best = items.reduce((a, b) => (a.line_total <= b.line_total ? a : b));
  const { tool, restaurant_id, ...filters } = search ?? {
    tool: "search_restaurants",
  };
  if (best.unit_price > 1) {
    const args = {
      ...filters,
      quantity: best.quantity,
      max_price: best.unit_price - 1,
      order_constraints: rules,
      limit: 3,
    };
    const found =
      tool === "get_menu" && restaurant_id
        ? await invoke("get_menu", { ...args, restaurant_id })
        : await invoke("search_restaurants", args);
    if (found.items.length) {
      const alternatives = [...found.items].sort(
        (a, b) => a.line_total - b.line_total,
      );
      const lowest = alternatives[0];
      const saving = best.line_total - lowest.line_total;
      return {
        items: alternatives,
        text: `${lowest.quantity > 1 ? lowest.quantity + " × " : ""}${lowest.name} comes to ₹${lowest.line_total}. You save ₹${saving} compared with the previous lowest total of ₹${best.line_total}. Your order limit stays the same.`,
      };
    }
  }
  return {
    items,
    minimum: true,
    text: `I couldn’t find a match below ₹${best.line_total} for the same quantity. Your limits are unchanged.`,
  };
}
