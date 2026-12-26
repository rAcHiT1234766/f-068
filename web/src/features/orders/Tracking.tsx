import { useEffect, useState, useId } from "react";
import { Check } from "lucide-react";
import type { Order } from "../../../../shared/contracts.ts";
import { money } from "../../lib/format.ts";
import { Action } from "../../components/ui/Action.tsx";
import { CheckoutProgress } from "../checkout/CheckoutProgress.tsx";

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
