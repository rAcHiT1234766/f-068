import { useEffect, useId, useState, type ReactNode } from "react";
import {
  Check,
  Clock3,
  Flame,
  MapPin,
  Plus,
  RotateCcw,
  Star,
} from "lucide-react";
import { Action } from "./controls.tsx";
import { FoodArt } from "./FoodArt.tsx";
import { money, type Order, type Preview } from "./api.ts";
import type { Profile } from "../../app/validation.ts";
import type { Item } from "../../app/tools.ts";

const diets = {
  veg: "Vegetarian",
  egg: "Contains egg",
  nonveg: "Non-vegetarian",
} as const;
/** The food-label mark Indian diners scan for. Shape differs as well as colour. */
export function Diet({ type }: { type: Item["veg_type"] }) {
  return (
    <span
      className={"diet " + type}
      role="img"
      aria-label={diets[type]}
      title={diets[type]}
    />
  );
}
export function Spice({ level }: { level: number }) {
  return (
    <span className="spice" role="img" aria-label={`Spice ${level} of 5`}>
      <span className="spice-word">Spice</span>
      <span className="pips">
        {Array.from({ length: 5 }, (_, k) => (
          <i key={k} className={k < level ? "on" : undefined} />
        ))}
      </span>
    </span>
  );
}
export const source = (s: string) =>
  s === "city_estimate" ? "city estimate" : "your coordinates";
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });

export function Choice({
  i,
  reason,
  inCart = 0,
  p,
  budget,
  onAdd,
  deferArt,
  disabled,
  pending,
}: {
  i: Item;
  reason?: string;
  inCart?: number;
  p: Profile;
  budget: number;
  onAdd: () => void;
  deferArt?: boolean;
  disabled: boolean;
  pending: boolean;
}) {
  const id = useId();
  return (
    <article
      id={"dish-" + i.dish_id}
      className="dish"
      aria-labelledby={id}
      tabIndex={-1}
    >
      <div className="dish-cover">
        <FoodArt name={i.name} defer={deferArt} />
        <span className="rating">
          <Star size={15} aria-hidden fill="currentColor" className="star" />
          <span className="sr-only">Rated</span> {i.rating}
        </span>
      </div>
      <div className="dish-body">
        <h3 id={id} className="dish-name">
          <Diet type={i.veg_type} />
          <span>{i.name}</span>
        </h3>
        <p className="dish-place">
          {i.restaurant.name} · {i.restaurant.cuisine}
        </p>
        <ul className="facts">
          <li>
            <Clock3 size={15} aria-hidden /> {i.eta_minutes} min
          </li>
          <li>
            <Flame size={15} aria-hidden /> Spice {i.spice_level}/5
          </li>
          {i.jain_friendly && <li className="tag">Jain-friendly</li>}
        </ul>
        <p className="allergy">
          {i.allergens.length
            ? "Contains " + i.allergens.join(", ").replaceAll("_", " ")
            : "No allergens listed"}
        </p>
      </div>
      <div className="dish-side">
        <p className="price">
          {money(i.line_total)}
          {i.quantity > 1 && (
            <small>
              {i.quantity} × {money(i.unit_price)}
            </small>
          )}
        </p>
        <Action
          className={inCart ? "add in-cart" : "add"}
          id={"add-" + i.dish_id}
          reason={
            pending
              ? "Adding this dish to your cart."
              : "Wait for your menu and cart to finish updating."
          }
          disabled={disabled}
          aria-busy={pending}
          aria-label={
            "Add " +
            i.name +
            " from " +
            i.restaurant.name +
            (inCart
              ? ". " + inCart + " in cart. Add " + i.quantity + " more."
              : "")
          }
          onClick={onAdd}
        >
          {pending ? (
            <>
              <span className="pulse" aria-hidden />
              Adding…
            </>
          ) : inCart ? (
            <span className="added" key={inCart}>
              <span aria-hidden>
                <Check size={17} strokeWidth={2.8} />
                <Plus size={17} />
              </span>
              {inCart} in cart
            </span>
          ) : (
            <>
              <Plus size={17} aria-hidden /> Add
            </>
          )}
        </Action>
      </div>
      <details className="why">
        <summary>Why this fits</summary>
        <ul>
          {reason && <li>{reason}</li>}
          <li>
            {diets[i.veg_type]}
            {i.jain_friendly ? ", Jain-friendly" : ""}
          </li>
          <li>
            {i.quantity} × {money(i.unit_price)}, within your {money(budget)}{" "}
            order limit
          </li>
          <li>
            {p.allergens.length
              ? "No " +
                p.allergens.join(", ").replaceAll("_", " ") +
                " listed. "
              : ""}
            The menu can’t rule out cross-contact.
          </li>
        </ul>
      </details>
    </article>
  );
}

export function Comparison({
  items,
  inspect,
}: {
  items: Item[];
  inspect: (id: string) => void;
}) {
  return (
    <table className="pick-comparison">
      <caption>Choose a dish to see its details</caption>
      <thead>
        <tr>
          <th scope="col">Dish</th>
          <th scope="col">Total</th>
          <th scope="col">Time</th>
          <th scope="col">Rating</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.dish_id}>
            <th scope="row">
              <button onClick={() => inspect(item.dish_id)}>
                {item.quantity > 1 && item.quantity + " × "}
                {item.name}
                <small>{item.restaurant.name}</small>
              </button>
            </th>
            <td>{money(item.line_total)}</td>
            <td>{item.eta_minutes} min</td>
            <td>
              {item.rating.toFixed(1)}
              <span className="sr-only"> out of 5</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export type Trace = { name: string; ms?: number; summary?: string };
const progress: Record<string, string> = {
  search_restaurants: "Finding dishes…",
  get_menu: "Checking the menu…",
  view_cart: "Checking your cart…",
  add_to_cart: "Updating your cart…",
  preview_order: "Checking prices…",
  place_order: "Placing your order…",
  track_order: "Checking delivery…",
  cancel_order: "Cancelling your order…",
};
export function Steps({ trace }: { trace: Trace[] }) {
  if (!trace.length) return null;
  const current = trace.at(-1)!;
  return (
    <>
      {current.ms === undefined && (
        <p className="working">
          <span className="pulse" aria-hidden />
          {progress[current.name] ?? "Working…"}
        </p>
      )}
      <details className="activity">
        <summary>What Genie checked</summary>
        <ol className="steps" aria-label="What Genie checked">
          {trace.map((t, k) => (
            <li key={k} className={t.ms === undefined ? "running" : undefined}>
              {t.ms === undefined ? (
                <span className="pulse" aria-hidden />
              ) : (
                <Check size={14} aria-hidden />
              )}
              <span>{t.ms === undefined ? "Working…" : t.summary}</span>
              <code>{t.name}</code>
              {t.ms !== undefined && <span className="ms">{t.ms} ms</span>}
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}

export function CheckoutProgress({
  step,
  highValue,
}: {
  step: "cart" | "review" | "confirm" | "placed";
  highValue: boolean;
}) {
  const stages = [
    "Cart",
    "Review",
    ...(highValue ? ["Confirm"] : []),
    "Placed",
  ];
  const current =
    step === "placed"
      ? stages.length - 1
      : step === "confirm"
        ? 2
        : step === "review"
          ? 1
          : 0;
  return (
    <ol className="checkout-progress" aria-label="Checkout progress">
      {stages.map((name, i) => (
        <li
          key={name}
          aria-current={current === i ? "step" : undefined}
          data-done={i < current}
        >
          <span className="step-number" aria-hidden>
            {i < current || step === "placed" ? (
              <Check size={14} strokeWidth={3} />
            ) : (
              i + 1
            )}
          </span>
          {name}
        </li>
      ))}
    </ol>
  );
}
export function Quote({
  preview,
  loading,
  decide,
  edit,
  listen,
}: {
  preview: Preview;
  loading: boolean;
  decide: (yes: boolean) => void;
  edit: () => void;
  listen: ReactNode;
}) {
  const id = useId();
  const second = preview.stage === 2;
  const twice = preview.total > 2000 && preview.stage === 1;
  return (
    <article className="quote" tabIndex={-1} aria-labelledby={id}>
      <CheckoutProgress
        step={second ? "confirm" : "review"}
        highValue={twice || second}
      />
      <div className="summary">
        <header>
          <div className="review-head">
            <p className="eyebrow">
              {second ? "Final confirmation" : "Review your order"}
            </p>
            <div className="reply-controls">
              {listen}
              <Action className="text" disabled={loading} onClick={edit}>
                Edit cart
              </Action>
            </div>
          </div>
          <h3 id={id}>{preview.items[0].restaurant.name}</h3>
        </header>
        <ul className="bill">
          {preview.items.map((i) => (
            <li key={i.dish_id}>
              <span className="what">
                <Diet type={i.veg_type} />
                <span>
                  {i.quantity} × {i.name}
                </span>
              </span>
              <span className="leader" aria-hidden />
              <span className="amount">{money(i.line_total)}</span>
            </li>
          ))}
        </ul>
        <dl className="sums">
          <div>
            <dt>Delivery and taxes</dt>
            <dd>{money(preview.fees)}</dd>
          </div>
          <div className="total">
            <dt>Total</dt>
            <dd>{money(preview.total)}</dd>
          </div>
        </dl>
        <p className="meta">
          <span>
            <MapPin size={15} aria-hidden /> {preview.destination} (
            {source(preview.location_source)})
          </span>
          <span>
            <Clock3 size={15} aria-hidden /> about {preview.eta_minutes} min
          </span>
        </p>
      </div>
      <div className="approval">
        {(twice || second) && (
          <p className="note warn">
            Orders above ₹2,000 are confirmed twice, so you see the amount again
            before anything is placed.
          </p>
        )}
        <p className="ask">{preview.question}</p>
        <div className="actions">
          <Action disabled={loading} onClick={() => decide(false)}>
            Decline
          </Action>
          <Action
            disabled={loading}
            className="primary"
            onClick={() => decide(true)}
          >
            <Check size={18} aria-hidden />
            {twice ? "Continue" : "Confirm"} {money(preview.total)}
          </Action>
        </div>
        <p className="fine">
          Price held until {time(preview.expires_at)}. Simulated order: nothing
          is charged.
        </p>
      </div>
    </article>
  );
}

const stages = [
  ["PLACED", "Placed", "Order placed"],
  ["ACCEPTED", "Accepted", "Restaurant accepted your order"],
  ["PREPARING", "Preparing", "Being prepared"],
  ["OUT_FOR_DELIVERY", "On the way", "On the way to you"],
  ["DELIVERED", "Delivered", "Delivered"],
] as const;
export function Tracking({
  value,
  onUpdate,
  cancel,
  loading,
}: {
  value: Order;
  onUpdate: (o: Order) => void;
  cancel: () => void;
  loading: boolean;
}) {
  const [expanded, expand] = useState(false);
  const [offline, set] = useState(false);
  const id = useId();
  const terminal = ["CANCELLED", "DELIVERED"].includes(value.status);
  useEffect(() => {
    if (terminal) return;
    const events = new EventSource("/api/orders/" + value.order_id + "/events");
    events.onmessage = (e) => {
      const o: Order = JSON.parse(e.data);
      if (o.order_id === value.order_id) {
        onUpdate(o);
        set(false);
      }
    };
    events.onerror = () => set(true);
    return () => events.close();
  }, [value.order_id, terminal, onUpdate]);
  const at = stages.findIndex(([s]) => s === value.status);
  const headline = value.status === "CANCELLED" ? "Cancelled" : stages[at][2];
  return (
    <article
      tabIndex={-1}
      className="tracking"
      data-status={value.status}
      aria-labelledby={id}
    >
      {value.status === "PLACED" && (
        <CheckoutProgress step="placed" highValue={value.total > 2000} />
      )}
      <div className="track-head">
        <div>
          <h3 id={id} aria-live="polite">
            <span key={value.status}>{headline}</span>
          </h3>
          <p>
            {value.receipt.items[0]?.restaurant.name} · Order #
            {value.order_id.slice(0, 8)}
          </p>
        </div>
        <strong className="amount">{money(value.total)}</strong>
      </div>
      <div className="track-controls">
        <p className="meta">
          {terminal
            ? "Simulated order"
            : "About " + value.eta_minutes + " min from placing"}
        </p>
        {!terminal && (
          <button
            className="quiet"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            {expanded ? "Hide tracking" : "Track order"}
          </button>
        )}
      </div>
      {expanded && value.status !== "CANCELLED" && (
        <ol className="track">
          {stages.map(([s, label], k) => (
            <li
              key={s}
              data-state={k < at ? "done" : k === at ? "now" : "next"}
              aria-current={k === at ? "step" : undefined}
            >
              <span className="node" aria-hidden>
                {k < at || (k === at && s === "DELIVERED") ? (
                  <Check size={12} strokeWidth={3} />
                ) : null}
              </span>
              <span className="label">{label}</span>
            </li>
          ))}
        </ol>
      )}
      {expanded && (
        <ul className="past-items">
          {value.receipt.items.map((i) => (
            <li key={i.dish_id}>
              {i.quantity} × {i.name}
            </li>
          ))}
        </ul>
      )}
      {offline && !terminal && (
        <p className="note">Reconnecting to delivery updates…</p>
      )}
      {value.can_cancel && (
        <div className="cancel-area">
          <Action className="cancel-order" disabled={loading} onClick={cancel}>
            Cancel order
          </Action>
        </div>
      )}
    </article>
  );
}

const statusName: Record<Order["status"], string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
/** Earlier orders. Ordering again re-checks everything and still asks first. */
export function Past({
  orders,
  blocked,
  loading,
  again,
}: {
  orders: Order[];
  blocked: boolean;
  loading: boolean;
  again: (o: Order) => void;
}) {
  if (!orders.length)
    return (
      <div className="cart-empty">
        <h3>No orders yet</h3>
        <p>Orders you place will appear here, ready to repeat.</p>
      </div>
    );
  return (
    <>
      {blocked && (
        <p className="note">
          Your cart already has dishes. Review or empty it to order again.
        </p>
      )}
      <ol className="past">
        {orders.map((o) => {
          const place = o.receipt.items[0]?.restaurant.name ?? "Order";
          const date = when(o.placed_at);
          const done = o.status === "DELIVERED" || o.status === "CANCELLED";
          return (
            <li key={o.order_id}>
              <article aria-labelledby={"past-" + o.order_id}>
                <div className="past-head">
                  <h3 id={"past-" + o.order_id}>{place}</h3>
                  <span className="status" data-status={o.status}>
                    {statusName[o.status]}
                  </span>
                </div>
                <p className="past-meta">
                  <time dateTime={o.placed_at}>{date}</time> · Order #
                  {o.order_id.slice(0, 8)}
                </p>
                <ul className="past-items">
                  {o.receipt.items.map((i) => (
                    <li key={i.dish_id}>
                      <Diet type={i.veg_type} />
                      <span>
                        {i.quantity} × {i.name}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="past-foot">
                  <strong className="amount">{money(o.total)}</strong>
                  {done ? (
                    <Action
                      className="quiet"
                      disabled={loading || blocked}
                      reason={
                        blocked
                          ? "Review or empty your current cart before ordering again."
                          : "Wait for the current order to finish updating."
                      }
                      aria-label={`Order again: ${place}, ${date}`}
                      onClick={() => again(o)}
                    >
                      <RotateCcw size={17} aria-hidden /> Order again
                    </Action>
                  ) : (
                    <small>In progress · tracking on home screen</small>
                  )}
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </>
  );
}
