import { Problem } from "../problem.ts";
import { usual } from "../commerce/history.ts";
import { combine } from "../commerce/policy.ts";
import { without, holds, drop, type Relax } from "../commerce/restrictions.ts";
import type { Limits } from "../validation.ts";
import { answerPicks, type Question, type Search } from "./followups.ts";
import type { Control } from "./input.ts";
import { extract } from "./language.ts";
import type { TurnContext } from "./state.ts";

export async function answer(
  { invoke, state, reply, emit, say }: TurnContext,
  question: Question,
) {
  const cart = await invoke("view_cart", {});
  const rules = combine(cart.order_constraints, state.rules ?? {});
  const result = await answerPicks(
    question,
    state.options ?? [],
    state.search,
    rules,
    invoke,
  );
  state.options = reply.items = result.items;
  reply.followUp = result.minimum ? "minimum" : question;
  emit("candidates", {
    items: reply.items,
    followUp: reply.followUp,
  });
  say(result.text);
}

export async function explore(
  { invoke, state, reply, emit, say, profile }: TurnContext,
  control: Control<"explore">,
) {
  const cart = await invoke("view_cart", {});
  state.rules = combine(
    cart.order_constraints,
    state.rules ?? {},
    control.order_constraints,
  );
  const found = await invoke("search_restaurants", {
    order_constraints: state.rules,
    limit: 3,
  });
  state.options = reply.items = found.items;
  emit("candidates", { items: found.items });
  say(
    found.items.length
      ? "Here are the top matches in " +
          profile.city +
          ". Prices are per serving."
      : "No dishes meet these limits in " +
          profile.city +
          ". Try a different filter.",
  );
}

export async function offerUsual(
  { profile, owner, invoke, state, reply, emit, say }: TurnContext,
  rules: Limits,
  message: string,
) {
  const favorite = profile.personalization
    ? await usual(owner, invoke, combine(rules, extract(message)))
    : undefined;
  if (!favorite)
    say(
      "I don’t have an eligible repeat order for you yet. What dish would you like?",
    );
  else {
    state.options = reply.items = [favorite];
    state.rules = combine(rules, extract(message));
    emit("candidates", { items: reply.items });
    say(
      "Your usual? " +
        favorite.name +
        " is available for ₹" +
        favorite.unit_price +
        ".",
    );
  }
}

const dietLimit = {
  jain: "Jain-only",
  veg: "vegetarian-only",
  eggetarian: "vegetarian-or-egg",
  nonveg: "diet",
} as const;
function named(r: Limits, { limit, allergen }: Relax) {
  if (limit === "all") return "all temporary order limits";
  if (limit === "max_total") return `the ₹${r.max_total} order limit`;
  if (limit === "max_eta_minutes")
    return `the ${r.max_eta_minutes}-minute delivery limit`;
  if (limit === "diet") return `the ${dietLimit[r.diet ?? "nonveg"]} limit`;
  if (limit === "allergen")
    return `the “no ${String(allergen).replaceAll("_", " ")}” limit`;
  return "the spice limit";
}

export async function relaxLimit(
  { owner, invoke, state, reply, emit, say }: TurnContext,
  control: Control<"relax">,
) {
  const relax = { limit: control.limit, allergen: control.allergen };
  if (relax.limit === "allergen" && !relax.allergen)
    throw new Problem("INVALID_INPUT", "Choose the limit to remove.");
  const cart = await invoke("view_cart", {});
  if (cart.version !== control.expected_version)
    throw new Problem("CART_CHANGED", "Refresh and try again.");
  const before = combine(cart.order_constraints, state.rules ?? {});
  // Only this conversation's limits change. Saved preferences are
  // applied by the service on every search and order regardless.
  state.rules = without(before, relax);
  if (holds(cart.order_constraints, relax))
    await drop(owner, cart.version, relax);
  const last: Search = state.search ?? { tool: "search_restaurants" };
  const { tool, restaurant_id, ...text } = last;
  const found =
    tool === "get_menu" && restaurant_id
      ? await invoke("get_menu", {
          ...text,
          restaurant_id,
          order_constraints: state.rules,
          limit: 3,
        })
      : await invoke("search_restaurants", {
          ...text,
          order_constraints: state.rules,
          limit: 3,
        });
  state.options = reply.items = found.items;
  emit("candidates", { items: found.items });
  say(
    `Removed ${named(before, relax)}. Your saved preferences still apply. ` +
      (found.items.length
        ? "Here are the top matches with your other limits."
        : found.message),
  );
}
