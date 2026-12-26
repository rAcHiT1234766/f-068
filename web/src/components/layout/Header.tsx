import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  LogOut,
  MapPin,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import type { Profile, Cart } from "../../../../shared/contracts.ts";
import { money } from "../../lib/format.ts";
import { Action } from "../ui/Action.tsx";
import { Logo } from "../ui/Brand.tsx";
import { Diet } from "../ui/Diet.tsx";
import { blank } from "../../features/menu/filters.ts";
import type { MenuNavigation } from "../../features/menu/useMenuNavigation.ts";
import { dietRule } from "../../features/preferences/diet.ts";

/** What the service enforces on every search and order, stated plainly. */
function Rules({ p }: { p: Profile }) {
  return (
    <div className="rules">
      <h2>Saved preferences</h2>
      <ul>
        <li>
          <span className="rule-icon" aria-hidden>
            <Diet type={p.diet === "nonveg" ? "nonveg" : "veg"} />
          </span>
          {dietRule[p.diet]}
        </li>
        <li>
          <ShieldCheck size={18} aria-hidden />
          {p.allergens.length
            ? "No " + p.allergens.join(", ").replaceAll("_", " ")
            : "No allergens excluded"}
        </li>
        <li>
          <Wallet size={18} aria-hidden />
          {money(p.budget)} budget
        </li>
      </ul>
    </div>
  );
}
export function Header({
  profile: p,
  menu,
  loading,
  cart,
  count: n,
  reviewing,
  actions,
}: {
  profile: Profile;
  menu: Pick<
    MenuNavigation,
    "view" | "home" | "showMenu" | "asking" | "inputId"
  >;
  loading: boolean;
  cart: Cart | undefined;
  count: number;
  reviewing: boolean;
  actions: {
    preferences: () => void;
    pastOrders: () => void;
    openCart: () => void;
    logout: () => void;
  };
}) {
  const { preferences, pastOrders, openCart, logout } = actions;
  const { view, home, showMenu, asking, inputId } = menu;
  return (
    <>
      <a className="skip" tabIndex={0} href={"#" + inputId}>
        Skip to {asking ? "message box" : "menu search"}
      </a>
      <a className="skip" tabIndex={0} href="#results">
        Skip to results
      </a>
      {n > 0 && (
        <button className="skip" onClick={openCart}>
          Skip to cart
        </button>
      )}
      <header className="top">
        <div className="bar">
          <Logo />
          <button className="place" onClick={preferences}>
            <MapPin size={18} aria-hidden />
            <span>
              <small>Delivering to</small>
              <strong>
                {p.address ? p.address + ", " : ""}
                {p.city}
              </strong>
            </span>
            <ChevronDown size={15} aria-hidden />
          </button>
          <nav aria-label="Menu and account" data-basket={n > 0 && !reviewing}>
            <Action
              aria-current={view === "home" ? "page" : undefined}
              disabled={loading}
              onClick={home}
            >
              {view === "home" ? (
                <Check size={20} strokeWidth={2.7} aria-hidden />
              ) : (
                <Compass size={20} aria-hidden />
              )}
              Discover
            </Action>
            <Action
              aria-current={view === "menu" ? "page" : undefined}
              disabled={loading}
              onClick={() => showMenu("", blank, "#genie-title")}
            >
              {view === "menu" ? (
                <Check size={20} strokeWidth={2.7} aria-hidden />
              ) : (
                <BookOpen size={20} aria-hidden />
              )}
              Full menu
            </Action>
            <button aria-label="Your orders" onClick={pastOrders}>
              <ReceiptText size={20} aria-hidden />
              Orders
            </button>
            <button aria-label="Profile and preferences" onClick={preferences}>
              <SlidersHorizontal size={20} aria-hidden />
              <span className="prefs-label">Preferences</span>
              <span className="prefs-short">Profile</span>
            </button>
            <Action
              id="cart-trigger"
              className={n ? "primary cartbar" : "cartbar"}
              disabled={loading || !cart}
              reason={
                !cart
                  ? "Wait for the cart to load. If loading fails, choose Refresh."
                  : undefined
              }
              onClick={openCart}
            >
              <ShoppingBag size={20} aria-hidden />
              <span className="cart-label">
                {n ? "Cart (" + n + ")" : "Cart"}
              </span>
              {cart && n > 0 && (
                <>
                  <span className="cart-total" key={cart.total}>
                    {money(cart.total)}
                  </span>
                  <span className="cart-balance">
                    {money(Math.abs(cart.headroom))}{" "}
                    {cart.headroom < 0 ? "over" : "left of"}{" "}
                    {money(cart.budget)}
                  </span>
                  <ChevronRight className="cart-arrow" size={18} aria-hidden />
                </>
              )}
            </Action>
          </nav>
          <Rules p={p} />
          <button className="quiet logout" onClick={logout}>
            <LogOut size={18} aria-hidden /> Sign out
          </button>
        </div>
      </header>
    </>
  );
}
