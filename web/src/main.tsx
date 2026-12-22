import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Clock3,
  MapPin,
  Mic,
  Minus,
  Plus,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import { Account, Logo } from "./Profile.tsx";
import { chat, request, money, type Preview, type Order } from "./api.ts";
import {
  approval,
  canSpeak,
  engine,
  readBack,
  speak,
  stopSpeaking,
  useDictation,
} from "./voice.ts";
import type { Profile } from "../../app/validation.ts";
import type { Cart, Item, Result } from "../../app/tools.ts";

type Trace = { name: string; ms?: number; summary?: string };
type Message = {
  role: "user" | "assistant";
  text: string;
  items?: Item[];
  trace?: Trace[];
};
type Session = {
  id: string;
  revision: number;
  messages: Message[];
  preview?: Preview;
  budgetQuestion?: string;
  adjustQuestion?: string;
};
const source = (s: string) =>
  s === "city_estimate" ? "City estimate" : "Your coordinates";
function Choice({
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
  return (
    <article className="choice">
      <div className="row">
        <strong>{i.name}</strong>
        <b>{money(i.line_total)}</b>
      </div>
      <p>
        {i.restaurant.name} · {i.restaurant.cuisine}
      </p>
      <div className="row">
        <small>
          <Star size={14} /> {i.rating} &nbsp; <Clock3 size={14} />{" "}
          {i.eta_minutes} min · Spice {i.spice_level}/5
        </small>
        <button className="add" disabled={disabled} onClick={onAdd}>
          <Plus size={16} /> Add
        </button>
      </div>
      <details>
        <summary>Why this fits</summary>
        <p>
          {i.quantity} × {money(i.unit_price)} · {i.veg_type}{" "}
          {i.jain_friendly ? "· Jain-friendly" : ""} · {money(p.budget)} profile
          limit
        </p>
        <small>
          Listed allergens — {i.allergens.join(", ") || "none"}. Cross-contact
          unknown.
        </small>
      </details>
    </article>
  );
}
function Tracking({
  value,
  onUpdate,
  cancel,
}: {
  value: Order;
  onUpdate: (o: Order) => void;
  cancel: () => void;
}) {
  const [offline, set] = useState(false);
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
  const steps = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ];
  return (
    <article className="tracking">
      <div className="row">
        <b>#{value.order_id.slice(0, 8)}</b>
        <strong>{money(value.total)}</strong>
      </div>
      <p>
        {value.status.replaceAll("_", " ")} · {value.eta_minutes} min estimate
      </p>
      {!terminal && (
        <progress max={5} value={steps.indexOf(value.status) + 1} />
      )}
      {offline && !terminal && <small>Reconnecting to delivery updates…</small>}
      {value.can_cancel && <button onClick={cancel}>Cancel order</button>}
    </article>
  );
}
function Genie({
  p,
  update,
  signout,
}: {
  p: Profile;
  update: (p: Profile) => void;
  signout: () => void;
}) {
  const [cart, setCart] = useState<Cart>(),
    [orders, setOrders] = useState<Order[]>([]);
  const [session, setSession] = useState<Session>(),
    [messages, setMessages] = useState<Message[]>([]);
  const [matches, setMatches] = useState<Item[]>([]),
    [query, setQuery] = useState("");
  const [error, fail] = useState(""),
    [loading, busy] = useState(false),
    [live, online] = useState(false);
  const [time, tick] = useState(Date.now());
  useEffect(() => {
    if (!session?.preview) return;
    const timer = setTimeout(
      () => tick(Date.now()),
      Math.max(0, Date.parse(session.preview.expires_at) - Date.now() + 50),
    );
    return () => clearTimeout(timer);
  }, [session?.preview]);
  const [draft, compose] = useState(""),
    [mobile, show] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    abort = useRef<AbortController | null>(null),
    composer = useRef<HTMLTextAreaElement>(null),
    bag = useRef<HTMLButtonElement>(null),
    sheet = useRef<HTMLElement>(null),
    log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  // True while the composer holds dictated text the user has not typed over.
  const voiced = useRef(false);
  const [aloud, setAloud] = useState(() => {
    try {
      return localStorage.getItem("twiggy-read-aloud") === "1";
    } catch {
      return false;
    }
  });
  const dictation = useDictation(
    (text) => {
      voiced.current = true;
      compose(text);
    },
    (message) => message && fail(message),
  );
  function readAloud(on: boolean) {
    setAloud(on);
    if (!on) stopSpeaking();
    try {
      localStorage.setItem("twiggy-read-aloud", on ? "1" : "0");
    } catch {
      /* A convenience only. */
    }
  }
  function send() {
    if (voiced.current && session?.preview && approval.test(draft)) {
      fail("Voice can’t approve an order. Tap Confirm to place it.");
      return;
    }
    dictation.stop();
    voiced.current = false;
    turn(draft);
  }
  async function refresh() {
    const [cart, orders, session] = await Promise.all([
      request<Cart>("cart"),
      request<Order[]>("orders"),
      request<Session>("conversation"),
    ]);
    setCart(cart);
    setOrders(orders);
    setSession(session);
    setMessages(session.messages);
  }
  const onUpdate = useCallback(
    (o: Order) =>
      setOrders((list) => list.map((i) => (i.order_id === o.order_id ? o : i))),
    [],
  );
  const [favorite, setFavorite] = useState<Item | null>(null);
  useEffect(() => {
    refresh().catch((e) => fail(e.message));
    // Offered only when completed orders support it and personalisation is on.
    request<{ item: Item | null }>("usual")
      .then((r) => setFavorite(r.item))
      .catch(() => setFavorite(null));
    fetch("/ready")
      .then((r) => r.json())
      .then((r) => online(!!r.model))
      .catch(() => online(false));
    return () => abort.current?.abort();
  }, [p]);
  useEffect(() => {
    if (log.current && follow.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [messages, session, orders.length]);
  useEffect(() => {
    if (mobile) sheet.current?.querySelector("button")?.focus();
  }, [mobile]);
  function close() {
    show(false);
    bag.current?.focus();
  }
  async function action(fn: () => Promise<void>) {
    if (loading) return;
    busy(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(
        (e as Error).name === "AbortError"
          ? "Stopped. Check your cart for completed changes."
          : (e as Error).message,
      );
    } finally {
      try {
        await refresh();
      } catch {
        fail("Reconnect and refresh to see the latest changes.");
      }
      busy(false);
      abort.current = null;
    }
  }
  function turn(message: string, control?: Record<string, unknown>) {
    if (!session || loading || !message.trim()) return;
    compose("");
    setMatches([]);
    show(false);
    follow.current = true;
    const controller = new AbortController();
    abort.current = controller;
    let reply: Message = { role: "assistant", text: "", trace: [] };
    const prior: Message[] = [...messages, { role: "user", text: message }];
    setMessages([...prior, reply]);
    let previewed: Preview | undefined;
    void action(async () => {
      await chat(
        {
          message,
          control,
          conversation_id: session.id,
          revision: session.revision,
        },
        controller.signal,
        (event) => {
          switch (event.type) {
            case "assistant_delta":
              reply = { ...reply, text: reply.text + String(event.text) };
              break;
            case "tool_started":
              reply = {
                ...reply,
                trace: [...reply.trace!, { name: String(event.name) }],
              };
              break;
            case "tool_finished":
              reply = {
                ...reply,
                trace: [
                  ...reply.trace!.slice(0, -1),
                  {
                    name: String(event.name),
                    ms: Number(event.ms),
                    summary: String(event.summary),
                  },
                ],
              };
              break;
            case "cart_updated":
              setCart(event.cart as Cart);
              break;
            case "candidates":
              reply = { ...reply, items: event.items as Item[] };
              break;
            case "preview_ready":
              previewed = event.preview as Preview;
              break;
            case "error":
              fail(String(event.message));
              break;
          }
          setMessages([...prior, reply]);
        },
      );
      // Read back quantities and the total before any confirmation.
      if (aloud) speak(previewed ? readBack(previewed) : reply.text);
    });
  }
  function change(id: string, quantity: number, op = "set") {
    turn(
      op === "remove"
        ? "Remove this dish"
        : op === "add"
          ? "Add this dish"
          : "Set quantity to " + quantity,
      {
        action: "cart",
        operation: op,
        dish_id: id,
        quantity: op === "remove" ? undefined : quantity,
        expected_version: cart?.version,
      },
    );
  }
  const suggestions: [string, Record<string, unknown>][] = [
    [
      "Spicy veg under ₹300",
      { diet: "veg", min_spice: 4, max_total: 299, max_eta_minutes: 30 },
    ],
    ["Mild & Jain-friendly", { diet: "jain", max_spice: 2 }],
    ["Within 25 minutes", { max_eta_minutes: 25 }],
  ];
  const n = cart?.items.reduce((a, i) => a + i.quantity, 0) ?? 0;
  const preview =
    session?.preview &&
    Date.parse(session.preview.expires_at) > time &&
    session.preview.version === cart?.version
      ? session.preview
      : undefined;
  return (
    <>
      <header>
        <div className="nav">
          <Logo />
          <button onClick={() => dialog.current?.showModal()}>
            <MapPin size={17} />
            {p.address || p.city}
            <ChevronDown size={15} />
          </button>
          <button
            aria-label="Profile and preferences"
            onClick={() => dialog.current?.showModal()}
          >
            <SlidersHorizontal size={18} />
            <span>Preferences</span>
          </button>
        </div>
      </header>
      <dialog ref={dialog}>
        <button
          aria-label="Close preferences"
          className="dismiss"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <Account
          current={p}
          saved={(v) => {
            dialog.current?.close();
            setMatches([]);
            update(v);
          }}
          logout={() =>
            void request("auth/logout", {})
              .then(signout)
              .catch((e) => fail(e.message))
          }
        />
      </dialog>
      <main>
        <section className="chat">
          <div className="row title">
            <h2>
              <Sparkles /> Genie
            </h2>
            <small>Simulated delivery</small>
          </div>
          <div
            className="log"
            ref={log}
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 100;
            }}
          >
            {!messages.length && !matches.length && (
              <div className="empty">
                <span className="sprout">
                  <Sparkles size={30} />
                </span>
                <h1>
                  What sounds good
                  <br />
                  in {p.city}?
                </h1>
                <div className="prompts">
                  {suggestions.map(([s, filters]) => (
                    <button
                      key={s}
                      disabled={loading || !session}
                      onClick={() =>
                        turn(s, {
                          action: "explore",
                          order_constraints: filters,
                        })
                      }
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, j) => (
              <div className={m.role} key={j}>
                {m.trace?.map((t, k) => (
                  <details key={k} className="trace">
                    <summary>
                      {t.ms === undefined ? "Working…" : t.summary}
                    </summary>
                    <small>
                      {t.name} · {t.ms ?? "…"} ms
                    </small>
                  </details>
                ))}
                {m.text &&
                  !(
                    m.role === "assistant" &&
                    j === messages.length - 1 &&
                    preview?.question === m.text
                  ) && <p>{m.text}</p>}
                {m.items?.map((i) => (
                  <Choice
                    key={i.dish_id}
                    i={i}
                    p={p}
                    disabled={loading || j < messages.length - 1}
                    onAdd={() => change(i.dish_id, i.quantity, "add")}
                  />
                ))}
              </div>
            ))}
            {matches.map((i) => (
              <Choice
                key={i.dish_id}
                i={i}
                p={p}
                disabled={loading}
                onAdd={() => change(i.dish_id, i.quantity, "add")}
              />
            ))}
            {favorite && !cart?.items.length && !preview && (
              <section className="usual" aria-label="Your usual">
                <div className="row">
                  <strong>Your usual?</strong>
                  <button onClick={() => setFavorite(null)}>Not now</button>
                </div>
                <small>
                  From your completed orders, with today’s price and your
                  current restrictions. Nothing is ordered until you confirm.
                </small>
                <Choice
                  i={favorite}
                  p={p}
                  disabled={loading}
                  onAdd={() => change(favorite.dish_id, 1, "add")}
                />
              </section>
            )}
            {preview && (
              <article className="quote" tabIndex={-1}>
                <strong>
                  {preview.stage === 2
                    ? "Final confirmation"
                    : "Review your order"}{" "}
                  · {preview.items[0].restaurant.name}
                </strong>
                {preview.items.map((i) => (
                  <div className="row" key={i.dish_id}>
                    <p>
                      {i.quantity} × {i.name}
                    </p>
                    <b>{money(i.line_total)}</b>
                  </div>
                ))}
                <small>
                  Fees ₹0 · {preview.destination} · {preview.eta_minutes} min ·{" "}
                  {source(preview.location_source)}
                </small>
                <h3>{preview.question}</h3>
                <div className="row">
                  <button disabled={loading} onClick={() => turn("No")}>
                    Decline
                  </button>
                  <button
                    disabled={loading}
                    className="primary"
                    onClick={() => turn("Yes")}
                  >
                    <Check size={18} />
                    {preview.total > 2000 && preview.stage === 1
                      ? "Continue"
                      : "Confirm"}{" "}
                    {money(preview.total)}
                  </button>
                </div>
              </article>
            )}
            {session?.budgetQuestion && (
              <div className="row">
                <button disabled={loading} onClick={() => turn("No")}>
                  Keep limit
                </button>
                <button
                  className="primary"
                  disabled={loading}
                  onClick={() => turn("Yes")}
                >
                  Approve new limit
                </button>
              </div>
            )}
            {session?.adjustQuestion && (
              <div className="row">
                <button disabled={loading} onClick={() => turn("No")}>
                  Keep my limits
                </button>
                <button
                  className="primary"
                  disabled={loading}
                  onClick={() => turn("Yes")}
                >
                  Allow this change
                </button>
              </div>
            )}
            {orders
              .filter(
                (o, j) => !j || !["CANCELLED", "DELIVERED"].includes(o.status),
              )
              .map((o) => (
                <Tracking
                  key={o.order_id}
                  value={o}
                  onUpdate={onUpdate}
                  cancel={() =>
                    turn("Cancel my order", {
                      action: "cancel",
                      order_id: o.order_id,
                    })
                  }
                />
              ))}
          </div>
          <footer>
            {error && (
              <p role="alert">
                {error}{" "}
                <button onClick={() => void action(refresh)}>Refresh</button>
              </p>
            )}
            {!live && (
              <small>
                Live chat needs a Gemini key. You can still browse and order
                from the menu.
              </small>
            )}
            <form
              className="search"
              onSubmit={(e) => {
                e.preventDefault();
                void action(async () => {
                  const result = await request<Result<"search_restaurants">>(
                    "restaurants",
                    { query: query.trim() || undefined, limit: 5 },
                  );
                  setMatches(result.items);
                  if (!result.items.length) fail(result.message);
                  follow.current = true;
                });
              }}
            >
              <input
                aria-label="Search menu"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search dishes or restaurants"
              />
              <button disabled={loading || !session}>Search menu</button>
            </form>
            {live && dictation.listening && (
              <small className="listening" role="status">
                Listening… Your browser may send this audio to its speech
                service. Twiggy keeps no audio. Check the text, then send.
              </small>
            )}
            {live && (
              <div className="composer">
                <textarea
                  aria-label="Message Genie"
                  rows={2}
                  ref={composer}
                  placeholder="Tell Genie what you’re craving…"
                  maxLength={1500}
                  value={draft}
                  onChange={(e) => {
                    voiced.current = false;
                    compose(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      send();
                    }
                  }}
                />
                {canSpeak && (
                  <button
                    aria-label={
                      aloud ? "Mute read-aloud" : "Read replies aloud"
                    }
                    aria-pressed={aloud}
                    title={aloud ? "Mute read-aloud" : "Read replies aloud"}
                    onClick={() => readAloud(!aloud)}
                  >
                    {aloud ? <Volume2 size={18} /> : <VolumeX size={18} />}
                  </button>
                )}
                {engine && (
                  <button
                    aria-label={
                      dictation.listening ? "Stop listening" : "Speak to Genie"
                    }
                    aria-pressed={dictation.listening}
                    title={
                      dictation.listening ? "Stop listening" : "Speak to Genie"
                    }
                    className={dictation.listening ? "listening" : undefined}
                    disabled={loading || !session}
                    onClick={() =>
                      dictation.listening
                        ? dictation.stop()
                        : (fail(""), dictation.start(draft))
                    }
                  >
                    <Mic size={18} />
                  </button>
                )}
                {abort.current ? (
                  <button
                    aria-label="Stop response"
                    onClick={() => abort.current?.abort()}
                  >
                    <Square size={18} />
                  </button>
                ) : (
                  <button
                    aria-label="Send message"
                    className="primary"
                    disabled={loading || !draft.trim() || !session}
                    onClick={send}
                  >
                    <ArrowUp />
                  </button>
                )}
              </div>
            )}
            <button
              ref={bag}
              className="mobile primary"
              onClick={() => show(true)}
            >
              <ShoppingBag size={18} /> Cart ({n}) · {money(cart?.total ?? 0)}
            </button>
          </footer>
        </section>
        {mobile && (
          <button className="shade" aria-label="Dismiss cart" onClick={close} />
        )}
        <aside
          className={mobile ? "shown" : ""}
          ref={sheet}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        >
          <div className="row">
            <h2>Your cart</h2>
            <button className="mobile" aria-label="Close cart" onClick={close}>
              <X size={20} />
            </button>
          </div>
          {!cart ? (
            <p>Loading cart…</p>
          ) : (
            <>
              {!cart.items.length ? (
                <div className="blank">
                  <ShoppingBag size={32} />
                  <strong>Your cart is empty</strong>
                  <p>Add a dish to see your total here.</p>
                </div>
              ) : (
                <>
                  <p>{cart.items[0].restaurant.name}</p>
                  {cart.items.map((i) => (
                    <article key={i.dish_id} className="line">
                      <div className="row">
                        <strong>{i.name}</strong>
                        <b>{money(i.line_total)}</b>
                      </div>
                      <div className="row">
                        <div className="quantity">
                          <button
                            disabled={loading || i.quantity === 1}
                            aria-label={"Decrease " + i.name}
                            onClick={() => change(i.dish_id, i.quantity - 1)}
                          >
                            <Minus size={14} />
                          </button>
                          {i.quantity}
                          <button
                            disabled={loading || i.quantity >= 99}
                            aria-label={"Increase " + i.name}
                            onClick={() => change(i.dish_id, i.quantity + 1)}
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                        <button
                          disabled={loading}
                          aria-label={"Remove " + i.name}
                          onClick={() => change(i.dish_id, 0, "remove")}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </article>
                  ))}
                  <div className="row">
                    <p>Subtotal</p>
                    {money(cart.subtotal)}
                  </div>
                  <div className="row">
                    <p>Delivery & taxes</p>
                    {money(cart.fees)}
                  </div>
                  <div className="row">
                    <h3>Total</h3>
                    <strong aria-live="polite">{money(cart.total)}</strong>
                  </div>
                  <small>
                    {money(cart.headroom)} left · {cart.eta_minutes} min ·{" "}
                    {source(cart.location_source)}
                  </small>
                  {cart.issues.length > 0 && (
                    <p role="alert">
                      Remove conflicting items or update preferences.{" "}
                      {cart.issues.join(", ").replaceAll("_", " ")}
                    </p>
                  )}
                  <button
                    className="primary"
                    disabled={loading || !!cart.issues.length}
                    onClick={() => {
                      if (preview) {
                        show(false);
                        document.querySelector<HTMLElement>(".quote")?.focus();
                      } else
                        turn("Review my order", {
                          action: "preview",
                          expected_version: cart.version,
                        });
                    }}
                  >
                    Review order
                  </button>
                </>
              )}
              <div className="preferences">
                <small>
                  {p.diet} · {money(p.budget)} budget{" "}
                  {p.allergens.length
                    ? "· Exclude " + p.allergens.join(", ")
                    : ""}
                </small>
              </div>
            </>
          )}
        </aside>
      </main>
    </>
  );
}
function App() {
  const [profile, update] = useState<Profile | null>(),
    [error, set] = useState("");
  useEffect(() => {
    function expired() {
      update(null);
    }
    window.addEventListener("expired", expired);
    request<Profile>("profile")
      .then(update)
      .catch((e) => {
        if (e.message !== "Please sign in again.")
          set("Unable to connect. Refresh to retry.");
      });
    return () => window.removeEventListener("expired", expired);
  }, []);
  if (profile === undefined)
    return <p role="status">{error || "Opening Twiggy…"}</p>;
  return profile ? (
    <Genie p={profile} update={update} signout={() => update(null)} />
  ) : (
    <div className="entry">
      <Account saved={update} />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
