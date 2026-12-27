import type { ReactNode } from "react";
import {
  ArrowRight,
  Clock3,
  Minus,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import type { Preview } from "../../../../shared/contracts.ts";
import { cartIssue } from "../../lib/api.ts";
import { money, source } from "../../lib/format.ts";
import { Action } from "../../components/ui/Action.tsx";
import { Diet } from "../../components/ui/Diet.tsx";
import { FoodArt } from "../../components/ui/FoodArt.tsx";
import { blank } from "../menu/filters.ts";
import { CheckoutProgress } from "../checkout/CheckoutProgress.tsx";
import type { OrderSession } from "../../hooks/useOrderSession.ts";
import type { CartDialogState } from "./useCartDialog.ts";
import type { MenuNavigation } from "../menu/useMenuNavigation.ts";
import type { Conversation, Turn } from "../chat/useConversation.ts";

export function CartDialog({
  dialog,
  state,
  connection,
  preview,
  showMenu,
  turn,
  change,
}: {
  dialog: CartDialogState;
  state: Pick<OrderSession, "cart" | "loading" | "locked" | "error">;
  connection: ReactNode;
  preview: Preview | undefined;
  showMenu: MenuNavigation["showMenu"];
  turn: Turn;
  change: Conversation["change"];
}) {
  const { sheet, cartOpen, close, setCartOpen } = dialog;
  const { cart, loading, locked, error } = state;
  const cartFixes = cart
    ? [...new Set(cart.issues)].map((code) => cartIssue(code, -cart.headroom))
    : [];

  return (
    <dialog
      ref={sheet}
      className="cart-panel"
      aria-labelledby="cart-title"
      inert={!cartOpen}
      aria-hidden={!cartOpen}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={(event) => {
        // A close event can arrive after the same dialog was reopened.
        if (!event.currentTarget.open) setCartOpen(false);
      }}
    >
      <div className="cart">
        <div className="cart-head">
          <h2 id="cart-title">
            <ShoppingBag size={22} aria-hidden /> Your order
          </h2>
          <button
            className="icon close"
            aria-label="Close cart"
            onClick={close}
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        {!cart ? (
          <p className="note">Loading your cart…</p>
        ) : !cart.items.length ? (
          <div className="cart-empty">
            <div className="meal-print" aria-hidden />
            <h3>Your cart is empty</h3>
            <p>Choose a dish from the menu or ask Genie for ideas.</p>
            <Action
              className="primary"
              disabled={loading}
              onClick={() => {
                close();
                showMenu("", blank, "#menu-search");
              }}
            >
              Browse menu <ArrowRight size={17} aria-hidden />
            </Action>
          </div>
        ) : (
          <>
            <CheckoutProgress step="cart" highValue={cart.total > 2000} />
            <div className="from">
              <strong>
                <Store size={18} aria-hidden />
                {cart.items[0].restaurant.name}
              </strong>
              <small>
                <Clock3 size={15} aria-hidden />
                About {cart.eta_minutes} min ({source(cart.location_source)})
              </small>
            </div>
            <ul className="lines">
              {cart.items.map((i) => (
                <li key={i.dish_id} id={"line-" + i.dish_id} className="line">
                  <FoodArt name={i.name} />
                  <div className="line-top">
                    <span className="what">
                      <Diet type={i.veg_type} />
                      <span>{i.name}</span>
                    </span>
                    <b className="amount" key={i.line_total}>
                      {money(i.line_total)}
                    </b>
                  </div>
                  <div className="line-bottom">
                    <div className="quantity">
                      <Action
                        disabled={locked || i.quantity === 1}
                        reason={
                          i.quantity === 1
                            ? "One is the minimum. Use Remove to take this dish out of the cart."
                            : undefined
                        }
                        aria-label={"Decrease " + i.name}
                        onClick={() => change(i.dish_id, i.quantity - 1)}
                      >
                        <Minus size={16} aria-hidden />
                      </Action>
                      <span className="count" key={i.quantity}>
                        <span className="sr-only">Quantity </span>
                        {i.quantity}
                      </span>
                      <Action
                        disabled={locked || i.quantity >= 99}
                        reason={
                          i.quantity >= 99
                            ? "The maximum is 99 portions per dish."
                            : undefined
                        }
                        aria-label={"Increase " + i.name}
                        onClick={() => change(i.dish_id, i.quantity + 1)}
                      >
                        <Plus size={16} aria-hidden />
                      </Action>
                    </div>
                    <small>{money(i.unit_price)} each</small>
                    <Action
                      className="remove"
                      disabled={locked}
                      aria-label={"Remove " + i.name}
                      onClick={() => change(i.dish_id, 0, "remove")}
                    >
                      <Trash2 size={16} aria-hidden /> Remove
                    </Action>
                    <small className="quantity-hint">
                      {i.quantity >= 99
                        ? "Maximum of 99 portions per dish."
                        : "Choose 1–99 portions or use Remove."}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
            <dl className="sums">
              <div>
                <dt>Subtotal</dt>
                <dd>{money(cart.subtotal)}</dd>
              </div>
              <div>
                <dt>Delivery and taxes</dt>
                <dd>{money(cart.fees)}</dd>
              </div>
              <div className="total">
                <dt>Total</dt>
                <dd aria-live="polite" aria-atomic="true">
                  <span key={cart.total}>{money(cart.total)}</span>
                </dd>
              </div>
            </dl>
            <div className="limit" data-over={cart.headroom < 0}>
              <p>
                <span>
                  <Wallet size={17} aria-hidden />
                  Order limit {money(cart.budget)}
                </span>
                <strong>
                  {money(Math.abs(cart.headroom))}{" "}
                  {cart.headroom < 0 ? "over" : "left"}
                </strong>
              </p>
              <div className="meter" aria-hidden>
                <span
                  style={{
                    transform:
                      "scaleX(" + Math.min(1, cart.total / cart.budget) + ")",
                  }}
                />
              </div>
            </div>
            <div className="cart-actions">
              {cartOpen && connection}
              {cartOpen && error && !connection && (
                <p role="alert" tabIndex={-1} className="alert">
                  {error}
                </p>
              )}
              {cartFixes.length > 0 && (
                <div id="cart-fixes" role="alert" className="alert">
                  {cartFixes.map((fix) => (
                    <p key={fix}>{fix}</p>
                  ))}
                </div>
              )}
              <Action
                className="primary block"
                disabled={locked || !!cartFixes.length}
                aria-describedby={cartFixes.length ? "cart-fixes" : undefined}
                reason={cartFixes[0]}
                onClick={() => {
                  if (preview) {
                    close();
                    document.querySelector<HTMLElement>(".quote")?.focus();
                  } else
                    turn("Review my order", {
                      action: "preview",
                      expected_version: cart.version,
                    });
                }}
              >
                {loading
                  ? "Updating cart…"
                  : preview
                    ? "Back to confirmation"
                    : "Review order"}
                {!loading && <ArrowRight size={18} aria-hidden />}
              </Action>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
