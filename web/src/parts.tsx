import { useEffect, useId, useState } from "react";
import {
  Check,
  Clock3,
  MapPin,
  Plus,
  ReceiptText,
  RotateCcw,
  Star,
} from "lucide-react";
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
  p,
  onAdd,
  disabled,
}: {
  i: Item;
  p: Profile;
  onAdd: () => void;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <article className="dish" aria-labelledby={id}>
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
            <Star size={15} aria-hidden fill="currentColor" className="star" />
            <span className="sr-only">Rated</span> {i.rating}
          </li>
          <li>
            <Clock3 size={15} aria-hidden /> {i.eta_minutes} min
          </li>
          <li>
            <Spice level={i.spice_level} />
          </li>
          {i.jain_friendly && <li className="tag">Jain-friendly</li>}
        </ul>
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
        <button
          className="add"
          disabled={disabled}
          aria-label={"Add " + i.name}
          onClick={onAdd}
        >
          <Plus size={17} aria-hidden /> Add
        </button>
      </div>
      <details className="why">
        <summary>Why this fits</summary>
        <ul>
          <li>
            {diets[i.veg_type]}
            {i.jain_friendly ? ", Jain-friendly" : ""}
          </li>
          <li>
            {i.quantity} × {money(i.unit_price)}, within your {money(p.budget)}{" "}
            order limit
          </li>
          <li>
            Listed allergens:{" "}
            {i.allergens.join(", ").replaceAll("_", " ") || "none"}. The menu
            can’t rule out cross-contact.
          </li>
        </ul>
      </details>
    </article>
  );
}

export type Trace = { name: string; ms?: number; summary?: string };
/** The real MCP calls behind a reply, shown plainly rather than hidden. */
export function Steps({ trace }: { trace: Trace[] }) {
  if (!trace.length) return null;
  return (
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
  );
}

export function Quote({
  preview,
  loading,
  decide,
}: {
  preview: Preview;
  loading: boolean;
  decide: (yes: boolean) => void;
}) {
  const id = useId();
  const second = preview.stage === 2;
  const twice = preview.total > 2000 && preview.stage === 1;
  return (
    <article className="quote" tabIndex={-1} aria-labelledby={id}>
      <header>
        <p className="eyebrow">
          {second ? "Final confirmation" : "Review your order"}
        </p>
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
        <MapPin size={15} aria-hidden /> {preview.destination} (
        {source(preview.location_source)}) · <Clock3 size={15} aria-hidden />{" "}
        about {preview.eta_minutes} min
      </p>
      {(twice || second) && (
        <p className="note warn">
          Orders above ₹2,000 are confirmed twice, so you see the amount again
          before anything is placed.
        </p>
      )}
      <p className="ask">{preview.question}</p>
      <div className="actions">
        <button disabled={loading} onClick={() => decide(false)}>
          Decline
        </button>
        <button
          disabled={loading}
          className="primary"
          onClick={() => decide(true)}
        >
          <Check size={18} aria-hidden />
          {twice ? "Continue" : "Confirm"} {money(preview.total)}
        </button>
      </div>
      <p className="fine">
        Price held until {time(preview.expires_at)}. Simulated order: nothing is
        charged.
      </p>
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
      className="tracking"
      data-status={value.status}
      aria-labelledby={id}
    >
      <div className="track-head">
        <div>
          <p className="eyebrow">
            Order #{value.order_id.slice(0, 8)} ·{" "}
            {value.receipt.items[0]?.restaurant.name}
          </p>
          <h3 id={id} aria-live="polite">
            {headline}
          </h3>
        </div>
        <strong className="amount">{money(value.total)}</strong>
      </div>
      {value.status !== "CANCELLED" && (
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
      <p className="meta">
        {value.status === "CANCELLED"
          ? "Nothing will be delivered. Simulated orders are never charged."
          : `About ${value.eta_minutes} min from placing · simulated delivery`}
      </p>
      {offline && !terminal && (
        <p className="note">Reconnecting to delivery updates…</p>
      )}
      {value.can_cancel && (
        <button className="quiet" disabled={loading} onClick={cancel}>
          Cancel order
        </button>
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
        <ReceiptText size={28} aria-hidden />
        <p>
          <strong>No orders yet</strong>
        </p>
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
                    <button
                      className="quiet"
                      disabled={loading || blocked}
                      aria-label={`Order again: ${place}, ${date}`}
                      onClick={() => again(o)}
                    >
                      <RotateCcw size={17} aria-hidden /> Order again
                    </button>
                  ) : (
                    <small>In progress · tracked in the chat</small>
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
