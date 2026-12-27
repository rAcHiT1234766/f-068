import { RotateCcw } from "lucide-react";
import type { Order } from "../../../../shared/contracts.ts";
import { money } from "../../lib/format.ts";
import { Action } from "../../components/ui/Action.tsx";
import { Diet } from "../../components/ui/Diet.tsx";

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
        <div className="meal-print" aria-hidden />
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
