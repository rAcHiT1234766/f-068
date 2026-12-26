import { randomUUID } from "node:crypto";
import { Problem } from "../problem.ts";
import { uniqueActiveOrder } from "../commerce/orders.ts";
import { review } from "./approvals.ts";
import type { Control } from "./input.ts";
import type { TurnContext } from "./state.ts";

export async function cancel(
  { owner, invoke, emit, say, tr }: TurnContext,
  orderId?: string,
) {
  const id = orderId ?? (await uniqueActiveOrder(owner));
  if (!id)
    return say(
      "Which order should I cancel? Choose one in your tracking cards.",
    );
  const order = await invoke("cancel_order", {
    order_id: id,
    request_id: randomUUID(),
  });
  emit("order_updated", { order });
  say(tr("Your order was cancelled.", "Aapka order cancel ho gaya."));
}

// A past dish is skipped, with the service's reason, when it no longer fits.
const blocks = new Set([
  "ALLERGEN_CONFLICT",
  "DIET_CONFLICT",
  "SPICE_CONFLICT",
  "ETA_CONFLICT",
  "RESTAURANT_CLOSED",
  "BUDGET_EXCEEDED",
  "CITY_MISMATCH",
]);

export async function reorder(ctx: TurnContext, control: Control<"reorder">) {
  const { invoke, state, say } = ctx;
  // Today's prices and today's rules decide; the usual preview and
  // approval still stand between this and a placed order.
  const cart = await invoke("view_cart", {});
  if (cart.version !== control.expected_version)
    throw new Problem("CART_CHANGED", "Refresh and try again.");
  if (cart.items.length)
    throw new Problem(
      "CART_NOT_EMPTY",
      "Your cart already has dishes. Review or remove them before ordering again.",
    );
  const past = await invoke("track_order", {
    order_id: control.order_id,
  });
  const lines = past.receipt.items;
  if (lines.length > 7)
    throw new Problem(
      "TOO_MANY_DISHES",
      "That order has too many dishes to repeat at once. Add them from the menu.",
    );
  let current = cart;
  const skipped: string[] = [];
  for (const line of lines)
    try {
      current = await invoke("add_to_cart", {
        operation: "add",
        dish_id: line.dish_id,
        quantity: line.quantity,
        expected_version: current.version,
        order_constraints: state.rules,
        request_id: randomUUID(),
      });
    } catch (e) {
      if (!(e instanceof Problem) || !blocks.has(e.code)) throw e;
      skipped.push(`Skipped ${line.name}. ${e.message}`);
    }
  if (current.items.length) state.rules = current.order_constraints;
  state.options = [];
  const number = past.order_id.slice(0, 8);
  const added = current.items.length;
  if (!added)
    say(
      [
        ...skipped,
        `Nothing from order #${number} can be ordered now. Your cart is unchanged.`,
      ].join(" "),
    );
  else {
    say(
      [
        `Added ${added === 1 ? "1 dish" : added + " dishes"} from order #${number} at today’s prices.`,
        ...skipped,
        "",
      ].join(" "),
    );
    await review(ctx, current);
  }
}
