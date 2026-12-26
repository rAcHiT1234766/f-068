import type { RefObject } from "react";
import { X } from "lucide-react";
import type { Cart, Order } from "../../../../shared/contracts.ts";
import { Action } from "../../components/ui/Action.tsx";
import { Past } from "./Past.tsx";
import type { OrderHistory } from "./useOrders.ts";

export function OrderHistoryDialog({
  history,
  list,
  cart,
  locked,
  reorder,
}: {
  history: RefObject<HTMLDialogElement | null>;
  list: OrderHistory;
  cart: Cart | undefined;
  locked: boolean;
  reorder: (o: Order) => void;
}) {
  const { orders, ordersError, ordersPending, loadOrders } = list;
  return (
    <dialog ref={history} aria-labelledby="orders-title">
      <button
        aria-label="Close orders"
        className="dismiss"
        onClick={() => history.current?.close()}
      >
        <X size={20} aria-hidden />
      </button>
      <div className="orders">
        <div className="account-head">
          <h2 id="orders-title">Your orders</h2>
          <p>
            Order again checks today’s prices and your current rules, then shows
            the total. Nothing is placed until you confirm.
          </p>
        </div>
        {ordersError && (
          <div role="alert" className="alert">
            <span>
              Couldn’t update your orders. Check your connection and try again.
            </span>
            <Action
              className="text"
              disabled={ordersPending}
              onClick={() => void loadOrders()}
            >
              Retry orders
            </Action>
          </div>
        )}
        {ordersPending && !orders.length && !ordersError && (
          <p role="status">Checking your orders…</p>
        )}
        {(orders.length > 0 || (!ordersPending && !ordersError)) && (
          <Past
            orders={orders}
            blocked={!!cart?.items.length}
            loading={locked || !cart || ordersError}
            again={reorder}
          />
        )}
      </div>
    </dialog>
  );
}
