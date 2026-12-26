import { useCallback, useRef, useState } from "react";
import type { Order } from "../../../../shared/contracts.ts";
import { request } from "../../lib/api.ts";

export function useOrders() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [lastOrder, track] = useState("");
  const [ordersError, ordersFailed] = useState(false);
  const [ordersPending, readingOrders] = useState(false);
  const orderRequest = useRef(0);
  async function loadOrders() {
    const id = ++orderRequest.current;
    readingOrders(true);
    try {
      const list = await request<Order[]>("orders");
      if (id !== orderRequest.current) return;
      setOrders(list);
      ordersFailed(false);
    } catch {
      if (id === orderRequest.current) ordersFailed(true);
    } finally {
      if (id === orderRequest.current) readingOrders(false);
    }
  }
  const onUpdate = useCallback((o: Order) => {
    if (o.status === "DELIVERED" || o.status === "CANCELLED") track(o.order_id);
    setOrders((list) => list.map((i) => (i.order_id === o.order_id ? o : i)));
  }, []);
  const active = orders.filter(
    (o) =>
      !["DELIVERED", "CANCELLED"].includes(o.status) ||
      o.order_id === lastOrder,
  );
  return {
    orders,
    active,
    loadOrders,
    ordersPending,
    ordersError,
    onUpdate,
    track,
  };
}
export type OrderHistory = ReturnType<typeof useOrders>;
