import { useEffect, useRef } from "react";
import { focus } from "../lib/focus.ts";
import type { OrderSession } from "./useOrderSession.ts";
import type { Checkout } from "../features/checkout/useCheckout.ts";
import type { CartDialogState } from "../features/cart/useCartDialog.ts";

export function useOrderFocus(
  { loading, session, error, cart, offline, stale }: OrderSession,
  { preview, decision }: Checkout,
  { sheet, close }: CartDialogState,
  n: number,
  notifyAdded: () => void,
) {
  const target = useRef("");
  useEffect(() => {
    if (loading || !target.current) return;
    if (offline || stale) {
      target.current = "";
      focus(".connection");
      return;
    }
    // Keep the same card in view after adding a dish.
    if (target.current.startsWith("#add-") && !error && !decision && !preview) {
      const button = document.querySelector<HTMLElement>(target.current);
      if (document.activeElement === document.body)
        button?.focus({ preventScroll: true });
      // The first item expands the mobile navigation over the last visible row.
      const nav = document.querySelector(".bar nav");
      if (
        button &&
        nav &&
        document.activeElement === button &&
        getComputedStyle(nav).position === "fixed" &&
        button.getBoundingClientRect().bottom > nav.getBoundingClientRect().top
      ) {
        button.scrollIntoView({ block: "nearest", behavior: "instant" });
      }
      if (cart && n) notifyAdded();
      target.current = "";
      return;
    }
    if (sheet.current?.open) {
      if (!decision && !preview && (error || !n)) {
        sheet.current
          .querySelector<HTMLElement>(error ? "[role=alert]" : ".close")
          ?.focus();
        target.current = "";
        return;
      }
      if (n && !error && !decision && !preview) {
        focus(
          target.current !== "#results" &&
            document.querySelector(target.current)
            ? target.current
            : ".cart .quantity button:enabled",
        );
        target.current = "";
        return;
      }
      close();
    }
    const selector = error
      ? "#failure"
      : preview
        ? ".quote"
        : decision
          ? ".decision"
          : target.current;
    target.current = "";
    focus(document.querySelector(selector) ? selector : "#results");
  }, [loading, session, error, preview, decision, n, cart, offline, stale]);
  return target;
}
