import { useEffect, useRef } from "react";
import { ShoppingBag } from "lucide-react";
import type { Profile, Order } from "../../shared/contracts.ts";
import { meal } from "../../shared/meals.ts";
import { request } from "./lib/api.ts";
import { money } from "./lib/format.ts";
import { Action } from "./components/ui/Action.tsx";
import { MenuFilters } from "./features/menu/MenuFilters.tsx";
import { Menu } from "./features/menu/Menu.tsx";
import { MenuLoading } from "./features/menu/MenuLoading.tsx";
import { Tracking } from "./features/orders/Tracking.tsx";
import { useOrders } from "./features/orders/useOrders.ts";
import { useOrderSession } from "./hooks/useOrderSession.ts";
import { useCheckout } from "./features/checkout/useCheckout.ts";
import { useCartDialog } from "./features/cart/useCartDialog.ts";
import { useVoiceControls } from "./features/chat/useVoiceControls.tsx";
import { useMenuNavigation } from "./features/menu/useMenuNavigation.ts";
import { useOrderFocus } from "./hooks/useOrderFocus.ts";
import { useConversation } from "./features/chat/useConversation.ts";
import { useNotice } from "./hooks/useNotice.ts";
import { Header } from "./components/layout/Header.tsx";
import { PreferencesDialog } from "./features/preferences/PreferencesDialog.tsx";
import { OrderHistoryDialog } from "./features/orders/OrderHistoryDialog.tsx";
import { CartDialog } from "./features/cart/CartDialog.tsx";
import { Discover } from "./features/menu/Discover.tsx";
import { OrderLimits } from "./features/checkout/OrderLimits.tsx";
import { Reply } from "./features/chat/Reply.tsx";
import { OrderReview } from "./features/checkout/OrderReview.tsx";
import { Transcript } from "./features/chat/Transcript.tsx";
import { ConnectionAlert } from "./components/layout/ConnectionAlert.tsx";
import { RequestError } from "./components/layout/RequestError.tsx";

export function OrderingScreen({
  profile,
  update,
  signout,
}: {
  profile: Profile;
  update: (p: Profile) => void;
  signout: () => void;
}) {
  const orderHistory = useOrders();
  const { orders, active, loadOrders, ordersError, onUpdate, track } =
    orderHistory;
  const state = useOrderSession(profile, loadOrders);
  const {
    cart,
    session,
    catalog,
    loading,
    offline,
    stale,
    fail,
    error,
    live,
    action,
    locked,
    adding,
    messages,
    abort,
    menuError,
  } = state;
  const checkout = useCheckout(session, cart);
  const { preview, decision } = checkout;
  const voice = useVoiceControls(state, preview);
  const { stopSpeaking, stopVoice, enabled, setSummary, listen } = voice;
  const menu = useMenuNavigation(live, stopVoice);
  const { showMenu, query, term, filters, view, display, inputId } = menu;
  const basket = useCartDialog(stopSpeaking);
  const { openCart, cartOpen, close } = basket;
  const { notice, notify } = useNotice();
  const itemCount = cart?.items.reduce((a, i) => a + i.quantity, 0) ?? 0;
  const quantities = new Map(
    cart?.items.map((item) => [item.dish_id, item.quantity]),
  );

  const target = useOrderFocus(state, checkout, basket, itemCount, () =>
    notify("added"),
  );
  const conversation = useConversation({
    state,
    menu,
    voice,
    close,
    track,
    target,
    clearNotice: () => notify(""),
  });
  const { said, send, turn, reply, add, change } = conversation;
  const dialog = useRef<HTMLDialogElement>(null),
    history = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const preferences = () => {
    stopSpeaking();
    dialog.current?.showModal();
  };
  function pastOrders() {
    stopSpeaking();
    history.current?.showModal();
    // Delivery stages move on with time, so read them fresh.
    void loadOrders();
  }
  function reorder(o: Order) {
    if (!cart) return;
    history.current?.close();
    turn("Order again from " + (o.receipt.items[0]?.restaurant.name ?? ""), {
      action: "reorder",
      order_id: o.order_id,
      expected_version: cart.version,
    });
  }
  const rules = catalog?.rules ?? session?.rules;

  const budget = Math.min(rules?.max_total ?? profile.budget, profile.budget);

  const period = meal(new Date());

  function logout() {
    stopVoice();
    void request("auth/logout", {})
      .then(signout)
      .catch((e) => fail(e.message));
  }
  function save(v: Profile) {
    // Keep the mounted results, sort and scroll offset while rechecking the menu.
    conversation.clearPicks();
    state.setSession(undefined);
    if (view === "reply") display("home");
    fail("");
    notify("saved");
    update(v);
  }
  const menuFilters = (
    <MenuFilters
      items={catalog?.items ?? []}
      query={query}
      disabled={!catalog || loading}
      filters={filters}
      apply={(f) => showMenu(query, f)}
    />
  );

  const connection = (offline || stale) && (
    <ConnectionAlert
      offline={offline}
      loading={loading}
      refresh={() => {
        state.checkGenie();
        target.current = cartOpen ? ".cart-panel .close" : "#" + inputId;
        void action();
      }}
    />
  );
  return (
    <div className="signed-in">
      {(notice || (loading && !cartOpen)) && (
        <p
          className="notice"
          role="status"
          data-cart-update={!!adding || notice === "added"}
        >
          {notice === "added" && cart
            ? "Added to cart · " + money(cart.total)
            : notice === "saved"
              ? "Preferences saved"
              : adding
                ? "Adding dish…"
                : !abort.current
                  ? "Checking your cart and menu…"
                  : "Waiting for Genie…"}
        </p>
      )}

      <Header
        profile={profile}
        menu={menu}
        cart={cart}
        count={itemCount}
        loading={loading}
        reviewing={!!preview || !!decision}
        actions={{ preferences, pastOrders, openCart, logout }}
      />
      <PreferencesDialog
        dialog={dialog}
        profile={profile}
        summary={{ enabled, change: setSummary }}
        save={save}
      />
      <OrderHistoryDialog
        history={history}
        list={orderHistory}
        cart={cart}
        locked={locked}
        reorder={reorder}
      />
      <CartDialog
        dialog={basket}
        state={state}
        preview={preview}
        turn={turn}
        showMenu={showMenu}
        change={change}
        connection={connection}
      />
      <main className="workspace">
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {said}
        </div>
        {active.map((o) => (
          <Tracking
            key={o.order_id}
            value={o}
            loading={locked}
            onUpdate={onUpdate}
            cancel={() =>
              turn("Cancel my order", {
                action: "cancel",
                order_id: o.order_id,
              })
            }
          />
        ))}

        <Discover
          state={state}
          menu={menu}
          voice={voice}
          send={send}
          turn={turn}
          menuFilters={menuFilters}
        />
        <div className="feed">
          <OrderLimits
            rules={rules}
            profile={profile}
            state={state}
            turn={turn}
            inputId={inputId}
          />
          {!cartOpen && connection}
          {!cartOpen && error && !connection && (
            <RequestError
              error={error}
              refresh={() => {
                target.current = "#" + inputId;
                if (!reply?.text && !decision && !preview && view === "reply")
                  display("home");
                void action();
              }}
              hasOrders={!!active.length}
              pastOrders={pastOrders}
              browse={() => {
                fail("");
                showMenu(query);
              }}
            />
          )}
          <section tabIndex={-1} id="results" aria-label="Results">
            <Reply
              state={state}
              menu={menu}
              voice={voice}
              checkout={checkout}
              conversation={conversation}
              profile={profile}
              quantities={quantities}
              budget={budget}
              count={itemCount}
              openCart={openCart}
            />
            <OrderReview
              state={state}
              checkout={checkout}
              turn={turn}
              budget={budget}
              count={itemCount}
              openCart={openCart}
              listen={listen}
            />
            {menuError && !connection && (
              <p role="alert" className="alert">
                The menu didn’t load. Check your connection, then choose Retry.{" "}
                <button
                  disabled={loading}
                  className="text"
                  onClick={() => {
                    target.current = "#results";
                    void action();
                  }}
                >
                  Retry
                </button>
              </p>
            )}
            {view !== "reply" && (
              <div className="menu-grid">
                {catalog ? (
                  <Menu
                    p={profile}
                    items={catalog.items}
                    quantities={quantities}
                    orders={orders}
                    reorder={
                      cart &&
                      !itemCount &&
                      !decision &&
                      !preview &&
                      !ordersError
                        ? reorder
                        : undefined
                    }
                    period={period}
                    query={term}
                    filters={filters}
                    filterControl={menuFilters}
                    apply={(f) => showMenu(term, f)}
                    clear={() => showMenu("")}
                    preferences={preferences}
                    disabled={locked}
                    adding={adding}
                    add={add}
                    budget={budget}
                    empty={catalog.message}
                    home={view === "home"}
                  />
                ) : (
                  !error && !menuError && !connection && <MenuLoading />
                )}
              </div>
            )}
          </section>
          {cart && itemCount > 0 && !decision && !preview && (
            <Action
              className="primary open-cart"
              onClick={openCart}
              disabled={loading}
            >
              <ShoppingBag size={20} aria-hidden /> Open cart ·{" "}
              {money(cart.total)}
            </Action>
          )}

          <Transcript messages={messages} voice={voice} />
          <footer className="safety">
            Images are illustrative. Menu information can’t rule out
            cross-contact. Simulated orders only. Nothing is charged.{" "}
            <a className="mcp-link" href="/?mcp" target="_blank" rel="noopener">
              MCP playground
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </footer>
        </div>
      </main>
    </div>
  );
}
