import { randomUUID } from "node:crypto";
import { Problem } from "../problem.ts";
import type { Cart } from "../commerce/tools.ts";
import type { Limits } from "../validation.ts";
import { review } from "./approvals.ts";
import type { Control } from "./input.ts";
import type { TurnContext } from "./state.ts";

async function setQuantity(
  ctx: TurnContext,
  cart: Cart,
  id: string,
  qty: number,
  inCart = false,
) {
  const { invoke, state, profile, emit, tr, say } = ctx;
  const item = cart.items.find((i) => i.dish_id === id);
  if (!item)
    throw new Problem("CART_CHANGED", "Choose the current dish again.");
  const projected = cart.total + (qty - item.quantity) * item.unit_price;
  if (
    projected > Math.min(cart.budget, state.rules?.max_total ?? cart.budget) &&
    projected <= profile.budget
  ) {
    const max = Math.min(Math.ceil(projected / 10) * 10, profile.budget);
    const question = tr(
      `That would cost ₹${projected}. Raise this order’s limit to ₹${max}?`,
      `Iska total ₹${projected} hoga. Is order ki limit ₹${max} kar dun?`,
    );
    state.budget = { id, qty, max, question, version: cart.version };
    say(question);
    emit("budget_required", { question });
    return;
  }
  const updated = await invoke("add_to_cart", {
    dish_id: id,
    quantity: qty,
    operation: "set",
    order_constraints: state.rules,
    expected_version: cart.version,
    request_id: randomUUID(),
  });
  if (inCart) say("Cart updated. The new total is ₹" + updated.total + ".");
  else await review(ctx, updated);
}

export async function editCart(ctx: TurnContext, control: Control<"cart">) {
  const { state, invoke, say } = ctx;
  const { operation, dish_id, quantity, expected_version } = control;
  const params = { operation, dish_id, quantity, expected_version };
  if (params.operation === "set") {
    const current = await invoke("view_cart", {});
    if (current.version !== params.expected_version || !params.quantity)
      throw new Problem("CART_CHANGED", "Refresh and try again.");
    await setQuantity(ctx, current, params.dish_id, params.quantity, true);
  } else {
    const cart = await invoke("add_to_cart", {
      ...params,
      request_id: randomUUID(),
      order_constraints: state.rules,
    });
    if (cart.items.length) state.rules = cart.order_constraints;
    const line = cart.items.find((i) => i.dish_id === params.dish_id);
    if (!cart.items.length) state.options = [];
    say(
      line
        ? "Added " +
            line.name +
            " from " +
            line.restaurant.name +
            ". " +
            line.eta_minutes +
            " min estimated."
        : cart.items.length
          ? "Dish removed."
          : "Your cart is empty.",
    );
  }
}

export async function doubleQuantity(ctx: TurnContext, cart: Cart) {
  const { say, tr } = ctx;
  const selected = cart.items.length === 1 ? cart.items[0] : undefined;
  if (selected) await setQuantity(ctx, cart, selected.dish_id, 2);
  else say(tr("Which dish should I make two of?", "Kaunsi dish do karni hai?"));
}

export async function makeMilder(ctx: TurnContext, cart: Cart, rules: Limits) {
  const { say, tr, invoke, state } = ctx;
  const selected = cart.items.length === 1 ? cart.items[0] : undefined;
  if (!selected)
    say(
      tr(
        "Which dish should I make less spicy?",
        "Kaunsi dish kam spicy karni hai?",
      ),
    );
  else if (selected.spice_level === 0)
    say(
      tr(
        "That dish is already at the lowest spice level.",
        "Yeh dish pehle se sabse kam spicy hai.",
      ),
    );
  else {
    const milder = {
      ...rules,
      min_spice: 0,
      max_spice: selected.spice_level - 1,
    };
    const matches = await invoke("get_menu", {
      restaurant_id: selected.restaurant_id,
      quantity: selected.quantity,
      order_constraints: milder,
      limit: 3,
    });
    const replacement = matches.items[0];
    if (!replacement)
      say(
        tr(
          "There’s no milder match at this restaurant. Your cart is unchanged.",
          "Is restaurant mein isse kam spicy option nahi hai. Aapka cart waisa hi hai.",
        ),
      );
    else {
      const swapped = await invoke("add_to_cart", {
        operation: "swap",
        dish_id: replacement.dish_id,
        replace_dish_id: selected.dish_id,
        expected_version: cart.version,
        order_constraints: milder,
        request_id: randomUUID(),
      });
      state.rules = swapped.order_constraints;
      await review(ctx, swapped);
    }
  }
}
