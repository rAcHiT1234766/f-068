import type { Cart, TurnControl } from "../../../shared/contracts.ts";

export function focus(selector: string) {
  const element = document.querySelector<HTMLElement>(selector);
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: no-preference)")
      .matches
      ? "smooth"
      : "instant",
    block:
      selector === "#results-title" ||
      selector === "#reply" ||
      selector === ".quote"
        ? "start"
        : "nearest",
  });
}

// Return focus to the control that changed a quantity, even after a cart refresh.
export function cartFocusTarget(
  control: Extract<TurnControl, { action: "cart" }>,
  cart: Cart | undefined,
) {
  if (control.operation === "add") return "#add-" + control.dish_id;
  if (control.operation === "remove") return "#results";
  const previous =
    cart?.items.find((i) => i.dish_id === control.dish_id)?.quantity ?? 0;
  const button =
    (control.quantity ?? 0) < previous ? "first-child" : "last-child";
  return "#line-" + control.dish_id + " .quantity button:enabled:" + button;
}
