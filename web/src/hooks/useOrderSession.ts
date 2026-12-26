import { useEffect, useRef, useState } from "react";
import type {
  Profile,
  Limits,
  Item,
  Cart,
  Session,
  Message,
} from "../../../shared/contracts.ts";
import { request } from "../lib/api.ts";
import type { OrderHistory } from "../features/orders/useOrders.ts";
import { useConnection } from "./useConnection.ts";

type Catalog = { items: Item[]; rules: Limits; message: string };

export function useOrderSession(
  profile: Profile,
  loadOrders: OrderHistory["loadOrders"],
) {
  const { live, offline, stale, needsRefresh, checkGenie, retryGenie } =
    useConnection();
  const [cart, setCart] = useState<Cart>();
  const [session, setSession] = useState<Session>(),
    [messages, setMessages] = useState<Message[]>([]);
  const [catalog, setCatalog] = useState<Catalog>();
  const [menuError, menuFailed] = useState(false);
  const [error, fail] = useState(""),
    [loading, busy] = useState(false);
  const locked = loading || offline || stale || !session;
  const [adding, setAdding] = useState("");
  const abort = useRef<AbortController | null>(null);
  async function refresh() {
    const [cart, session, catalog] = await Promise.all([
      request<Cart>("cart"),
      request<Session>("conversation"),
      request<Catalog>("discover").catch(() => undefined),
      loadOrders(),
    ]);
    setCatalog(catalog);
    menuFailed(!catalog);
    setCart(cart);
    needsRefresh(false);
    setSession(session);
    setMessages(session.messages);
  }
  useEffect(() => {
    refresh().catch(() => needsRefresh(true));
    checkGenie();
    return () => abort.current?.abort();
  }, [profile]);
  async function action(fn?: () => Promise<void>) {
    if (loading) return;
    busy(true);
    fail("");
    try {
      await fn?.();
    } catch (e) {
      const exception = e as Error;
      fail(
        exception.name === "AbortError"
          ? "Stopped. Check your cart for completed changes."
          : exception.name === "TimeoutError"
            ? "The request took too long. Check your cart and orders before trying again."
            : exception.message,
      );
    } finally {
      try {
        await refresh();
      } catch {
        needsRefresh(true);
      }
      busy(false);
      setAdding("");
      abort.current = null;
    }
  }
  return {
    cart,
    setCart,
    session,
    setSession,
    messages,
    setMessages,
    catalog,
    menuError,
    error,
    fail,
    loading,
    live,
    offline,
    stale,
    checkGenie,
    retryGenie,
    locked,
    adding,
    setAdding,
    abort,
    action,
  };
}
export type OrderSession = ReturnType<typeof useOrderSession>;
