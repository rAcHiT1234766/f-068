import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  ArrowUp,
  MapPin,
  Mic,
  Minus,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from "lucide-react";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "@fontsource-variable/fraunces/opsz.css";
import "./style.css";
import "./theme.ts";
import { Account, Logo, Sample } from "./Profile.tsx";
import { chat, request, money, type Preview, type Order } from "./api.ts";
import {
  Choice,
  Diet,
  Past,
  Quote,
  Steps,
  Tracking,
  source,
  type Trace,
} from "./parts.tsx";
import {
  approval,
  canSpeak,
  engine,
  readBack,
  speak,
  stopSpeaking,
  useDictation,
} from "./voice.ts";
import { clockTime, meal } from "../../app/meals.ts";
import type { Limits, Profile } from "../../app/validation.ts";
import type { Cart, Item, Result } from "../../app/tools.ts";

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
  rules?: Limits;
};
// Devanagari gets its own language tag so screen readers switch voices.
const lang = (text: string) => (/[ऀ-ॿ]/.test(text) ? "hi" : undefined);
const dietRule = {
  veg: "Vegetarian only",
  jain: "Jain only",
  eggetarian: "Vegetarian or egg",
  nonveg: "Any diet",
} as const;
const mealName = {
  breakfast: "breakfast time",
  lunch: "lunch time",
  snack: "snack time",
  dinner: "dinner time",
  "late night": "late night",
} as const;
/** What the service enforces on every search and order, stated plainly. */
function Rules({ p, edit }: { p: Profile; edit: () => void }) {
  return (
    <div className="rules">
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
          Up to {money(p.budget)} an order
        </li>
        <li>
          <MapPin size={18} aria-hidden />
          {p.address ? p.address + ", " : ""}
          {p.city}
        </li>
      </ul>
      <button className="text" onClick={edit}>
        Change preferences
      </button>
    </div>
  );
}
type Chip = {
  limit: "diet" | "max_total" | "max_eta_minutes" | "spice" | "allergen";
  allergen?: string;
  label: string;
};
const strictness = ["jain", "veg", "eggetarian", "nonveg"] as const;
/** Temporary limits Genie holds for this order. Saved preferences are not
    listed: the service applies them always and they can't be removed here. */
function chips(r: Limits | undefined, p: Profile): Chip[] {
  if (!r) return [];
  const list: Chip[] = [];
  if (r.diet && strictness.indexOf(r.diet) < strictness.indexOf(p.diet))
    list.push({ limit: "diet", label: dietRule[r.diet] });
  if (r.max_total !== undefined && r.max_total < p.budget)
    list.push({ limit: "max_total", label: "Up to " + money(r.max_total) });
  if (r.max_eta_minutes !== undefined)
    list.push({
      limit: "max_eta_minutes",
      label: `Within ${r.max_eta_minutes} min`,
    });
  const low = r.min_spice ?? 0,
    high = r.max_spice ?? 5;
  if (low > 0 || high < 5)
    list.push({
      limit: "spice",
      label:
        low === high
          ? `Spice ${low} only`
          : low > 0 && high < 5
            ? `Spice ${low} to ${high}`
            : low > 0
              ? `Spice ${low} or more`
              : `Spice ${high} or less`,
    });
  for (const a of r.exclude_allergens ?? [])
    if (!p.allergens.includes(a))
      list.push({
        limit: "allergen",
        allergen: a,
        label: "No " + a.replaceAll("_", " "),
      });
  return list;
}
const starters: [string, string, Record<string, unknown>][] = [
  [
    "Spicy veg under ₹300",
    "Spice 4 or 5, arriving within 30 minutes",
    { diet: "veg", min_spice: 4, max_total: 299, max_eta_minutes: 30 },
  ],
  [
    "Mild & Jain-friendly",
    "Jain-friendly dishes with spice 2 or less",
    { diet: "jain", max_spice: 2 },
  ],
  [
    "Within 25 minutes",
    "Anything that reaches you in 25 minutes or less",
    { max_eta_minutes: 25 },
  ],
];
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
  // Announced once per turn, so screen readers don't read every streamed word.
  const [said, announce] = useState("");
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
    history = useRef<HTMLDialogElement>(null),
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
    // The welcome screen starts at the top; a conversation follows the newest reply.
    if (log.current && follow.current && messages.length)
      log.current.scrollTop = log.current.scrollHeight;
  }, [messages, session, cart, matches, loading, orders.length]);
  useEffect(() => {
    if (mobile) sheet.current?.querySelector("button")?.focus();
  }, [mobile]);
  function close() {
    show(false);
    bag.current?.focus();
  }
  const preferences = () => dialog.current?.showModal();
  function pastOrders() {
    history.current?.showModal();
    // Delivery stages move on with time, so read them fresh.
    request<Order[]>("orders")
      .then(setOrders)
      .catch(() => undefined);
  }
  function reorder(o: Order) {
    history.current?.close();
    turn("Order again from " + (o.receipt.items[0]?.restaurant.name ?? ""), {
      action: "reorder",
      order_id: o.order_id,
      expected_version: cart?.version,
    });
  }
  const limits = chips(session?.rules, p);
  // A removed chip takes focus with it; hand it to the next chip instead.
  const refocus = useRef<number | null>(null);
  useEffect(() => {
    if (loading || refocus.current === null) return;
    const left = document.querySelectorAll<HTMLElement>(".limits button");
    (
      left[Math.min(refocus.current, left.length - 1)] ??
      document.getElementById(live ? "composer" : "menu-search")
    )?.focus();
    refocus.current = null;
  }, [loading, session, live]);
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
    announce("");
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
      const summary = previewed ? readBack(previewed) : reply.text;
      announce("Genie: " + summary);
      if (aloud) speak(summary);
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
  const n = cart?.items.reduce((a, i) => a + i.quantity, 0) ?? 0;
  const preview =
    session?.preview &&
    Date.parse(session.preview.expires_at) > time &&
    session.preview.version === cart?.version
      ? session.preview
      : undefined;
  const now = new Date();
  const last = messages.length - 1;
  const decision = session?.adjustQuestion
    ? (["Keep my limits", "Allow this change"] as const)
    : session?.budgetQuestion
      ? (["Keep limit", "Approve new limit"] as const)
      : undefined;
  const sheetOpen = mobile;
  return (
    <>
      <a
        className="skip"
        tabIndex={sheetOpen ? -1 : 0}
        href={live ? "#composer" : "#menu-search"}
      >
        Skip to {live ? "message box" : "menu search"}
      </a>
      <header className="top" inert={sheetOpen}>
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
          </button>
          <p className="sim">Simulated orders · nothing is charged</p>
          <button
            className="settings orders-open"
            aria-label="Your orders"
            onClick={pastOrders}
          >
            <ReceiptText size={18} aria-hidden />
            <span>Orders</span>
          </button>
          <button
            className="settings"
            aria-label="Profile and preferences"
            onClick={preferences}
          >
            <SlidersHorizontal size={18} aria-hidden />
            <span>Preferences</span>
          </button>
        </div>
      </header>
      <dialog ref={dialog} aria-labelledby="prefs-title">
        <button
          aria-label="Close preferences"
          className="dismiss"
          onClick={() => dialog.current?.close()}
        >
          <X size={20} aria-hidden />
        </button>
        <Account
          current={p}
          titleId="prefs-title"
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
              Order again checks today’s prices and your current rules, then
              shows the total. Nothing is placed until you confirm.
            </p>
          </div>
          <Past
            orders={orders}
            blocked={!!cart?.items.length}
            loading={loading || !cart || !session}
            again={reorder}
          />
        </div>
      </dialog>
      <main className="layout">
        <section
          className="conversation"
          aria-labelledby="genie-title"
          inert={sheetOpen}
        >
          <h1 id="genie-title" className="sr-only">
            Genie, your food ordering assistant
          </h1>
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
              <div className="welcome">
                <p className="eyebrow">
                  {clockTime(now)} · {mealName[meal(now)]} in {p.city}
                </p>
                <h2>What would you like to eat?</h2>
                <p className="lede">
                  Tell Genie in your own words, in English or Hinglish. It
                  checks every dish against your rules and asks before placing
                  anything.
                </p>
                <Rules p={p} edit={preferences} />
                <h3 className="starters-title">Or start with</h3>
                <ul className="starters">
                  {starters.map(([title, note, filters]) => (
                    <li key={title}>
                      <button
                        disabled={loading || !session}
                        onClick={() =>
                          turn(title, {
                            action: "explore",
                            order_constraints: filters,
                          })
                        }
                      >
                        <span>
                          <strong>{title}</strong>
                          <small>{note}</small>
                        </span>
                        <ArrowRight size={18} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {messages.map((m, j) =>
              m.role === "user" ? (
                <div className="msg user" key={j}>
                  <span className="sr-only">You: </span>
                  <p lang={lang(m.text)}>{m.text}</p>
                </div>
              ) : (
                <div className="msg genie" key={j}>
                  <p className="who">Genie</p>
                  {m.trace && <Steps trace={m.trace} />}
                  {j === last && loading && !m.text && !m.trace?.length && (
                    <p className="thinking">
                      <span className="pulse" aria-hidden /> Thinking…
                    </p>
                  )}
                  {m.text && !(j === last && preview?.question === m.text) && (
                    <p className="said" lang={lang(m.text)}>
                      {m.text}
                    </p>
                  )}
                  {m.items && m.items.length > 0 && (
                    <div className="choices">
                      {m.items.map((i) => (
                        <Choice
                          key={i.dish_id}
                          i={i}
                          p={p}
                          disabled={loading || j < last}
                          onAdd={() => change(i.dish_id, i.quantity, "add")}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ),
            )}
            {matches.length > 0 && (
              <section className="msg genie" aria-label="Menu results">
                <p className="who">Menu</p>
                <div className="choices">
                  {matches.map((i) => (
                    <Choice
                      key={i.dish_id}
                      i={i}
                      p={p}
                      disabled={loading}
                      onAdd={() => change(i.dish_id, i.quantity, "add")}
                    />
                  ))}
                </div>
              </section>
            )}
            {favorite && !cart?.items.length && !preview && (
              <section className="usual" aria-label="Your usual">
                <div className="usual-head">
                  <p className="eyebrow">
                    <RotateCcw size={15} aria-hidden /> Your usual?
                  </p>
                  <button className="text" onClick={() => setFavorite(null)}>
                    Not now
                  </button>
                </div>
                <p>
                  From your completed orders, with today’s price and your
                  current restrictions. Nothing is ordered until you confirm.
                </p>
                <Choice
                  i={favorite}
                  p={p}
                  disabled={loading}
                  onAdd={() => change(favorite.dish_id, 1, "add")}
                />
              </section>
            )}
            {preview && (
              <Quote
                preview={preview}
                loading={loading}
                decide={(yes) => turn(yes ? "Yes" : "No")}
              />
            )}
            {decision && (
              <div
                className="decision"
                role="group"
                aria-labelledby="decision-note"
              >
                <p id="decision-note">
                  <SlidersHorizontal size={17} aria-hidden /> Your limits stay
                  as they are unless you allow this.
                </p>
                <div className="actions">
                  <button disabled={loading} onClick={() => turn("No")}>
                    {decision[0]}
                  </button>
                  <button
                    className="primary"
                    disabled={loading}
                    onClick={() => turn("Yes")}
                  >
                    {decision[1]}
                  </button>
                </div>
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
                  loading={loading}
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
          <div className="dock">
            <div className="sr-only" aria-live="polite">
              {said}
            </div>
            {error && (
              <p role="alert" className="alert">
                <span>{error}</span>{" "}
                <button className="text" onClick={() => void action(refresh)}>
                  Refresh
                </button>
              </p>
            )}
            {!live && (
              <p className="note">
                Live chat needs a Gemini key. You can still search the menu and
                order.
              </p>
            )}
            {limits.length > 0 && (
              <div
                className="limits"
                role="group"
                aria-labelledby="limits-title"
              >
                <span id="limits-title">Limits for this order</span>
                <ul>
                  {limits.map((c, k) => (
                    <li key={c.limit + (c.allergen ?? "")}>
                      <button
                        disabled={loading || !cart}
                        aria-label={"Remove limit: " + c.label}
                        onClick={() => {
                          refocus.current = k;
                          turn(`Remove “${c.label}”`, {
                            action: "relax",
                            limit: c.limit,
                            allergen: c.allergen,
                            expected_version: cart?.version,
                          });
                        }}
                      >
                        {c.label}
                        <X size={15} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <form
              className="search"
              role="search"
              aria-label="Find dishes"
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
              <Search size={18} aria-hidden />
              <input
                id="menu-search"
                aria-label="Search menu"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Dish, restaurant or cuisine"
                enterKeyHint="search"
              />
              <button className="quiet" disabled={loading || !session}>
                Search
              </button>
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
                  id="composer"
                  aria-label="Message Genie"
                  rows={1}
                  ref={composer}
                  placeholder="What are you craving?"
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
                <div className="tools">
                  {canSpeak && (
                    <button
                      className="icon"
                      aria-label={
                        aloud ? "Mute read-aloud" : "Read replies aloud"
                      }
                      aria-pressed={aloud}
                      title={aloud ? "Mute read-aloud" : "Read replies aloud"}
                      onClick={() => readAloud(!aloud)}
                    >
                      {aloud ? (
                        <Volume2 size={20} aria-hidden />
                      ) : (
                        <VolumeX size={20} aria-hidden />
                      )}
                    </button>
                  )}
                  {engine && (
                    <button
                      aria-label={
                        dictation.listening
                          ? "Stop listening"
                          : "Speak to Genie"
                      }
                      aria-pressed={dictation.listening}
                      title={
                        dictation.listening
                          ? "Stop listening"
                          : "Speak to Genie"
                      }
                      className={
                        "icon" + (dictation.listening ? " listening" : "")
                      }
                      disabled={loading || !session}
                      onClick={() =>
                        dictation.listening
                          ? dictation.stop()
                          : (fail(""), dictation.start(draft))
                      }
                    >
                      <Mic size={20} aria-hidden />
                    </button>
                  )}
                  {abort.current ? (
                    <button
                      className="icon send"
                      aria-label="Stop response"
                      onClick={() => abort.current?.abort()}
                    >
                      <Square size={16} fill="currentColor" aria-hidden />
                    </button>
                  ) : (
                    <button
                      aria-label="Send message"
                      className="icon send primary"
                      disabled={loading || !draft.trim() || !session}
                      onClick={send}
                    >
                      <ArrowUp size={20} aria-hidden />
                    </button>
                  )}
                </div>
              </div>
            )}
            {live && (
              <small className="hint">
                Enter sends · Shift + Enter adds a line · Genie asks before
                ordering
              </small>
            )}
            {n > 0 && (
              <button
                ref={bag}
                className="cartbar primary"
                onClick={() => show(true)}
              >
                <ShoppingBag size={19} aria-hidden />
                <span>Cart ({n})</span>
                <span className="sum">{money(cart?.total ?? 0)}</span>
                <span className="go">
                  View <ArrowRight size={17} aria-hidden />
                </span>
              </button>
            )}
          </div>
        </section>
        {sheetOpen && (
          <button
            className="shade"
            aria-label="Dismiss cart"
            tabIndex={-1}
            onClick={close}
          />
        )}
        <aside
          className={"cart" + (sheetOpen ? " shown" : "")}
          ref={sheet}
          aria-labelledby="cart-title"
          role={sheetOpen ? "dialog" : undefined}
          aria-modal={sheetOpen || undefined}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        >
          <div className="cart-head">
            <h2 id="cart-title">Your order</h2>
            <button
              className="icon close"
              aria-label="Close cart"
              onClick={close}
            >
              <X size={20} aria-hidden />
            </button>
          </div>
          {!cart ? (
            <p className="note">Loading your cart…</p>
          ) : !cart.items.length ? (
            <div className="cart-empty">
              <ShoppingBag size={28} aria-hidden />
              <p>
                <strong>Nothing here yet</strong>
              </p>
              <p>Ask Genie or search the menu, then add a dish.</p>
            </div>
          ) : (
            <>
              <p className="from">
                From <strong>{cart.items[0].restaurant.name}</strong>
              </p>
              <ul className="lines">
                {cart.items.map((i) => (
                  <li key={i.dish_id} className="line">
                    <div className="line-top">
                      <span className="what">
                        <Diet type={i.veg_type} />
                        <span>{i.name}</span>
                      </span>
                      <b className="amount">{money(i.line_total)}</b>
                    </div>
                    <div className="line-bottom">
                      <div className="quantity">
                        <button
                          disabled={loading || i.quantity === 1}
                          aria-label={"Decrease " + i.name}
                          onClick={() => change(i.dish_id, i.quantity - 1)}
                        >
                          <Minus size={16} aria-hidden />
                        </button>
                        <span className="count">
                          <span className="sr-only">Quantity </span>
                          {i.quantity}
                        </span>
                        <button
                          disabled={loading || i.quantity >= 99}
                          aria-label={"Increase " + i.name}
                          onClick={() => change(i.dish_id, i.quantity + 1)}
                        >
                          <Plus size={16} aria-hidden />
                        </button>
                      </div>
                      <small>{money(i.unit_price)} each</small>
                      <button
                        className="icon remove"
                        disabled={loading}
                        aria-label={"Remove " + i.name}
                        onClick={() => change(i.dish_id, 0, "remove")}
                      >
                        <Trash2 size={18} aria-hidden />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <dl className="sums">
                <div>
                  <dt>Subtotal</dt>
                  <dd>{money(cart.subtotal)}</dd>
                </div>
                <div>
                  <dt>Delivery and taxes</dt>
                  <dd>{money(cart.fees)}</dd>
                </div>
                <div className="total">
                  <dt>Total</dt>
                  <dd aria-live="polite">{money(cart.total)}</dd>
                </div>
              </dl>
              <div className="limit">
                <div className="meter" aria-hidden>
                  <span
                    style={{
                      inlineSize:
                        Math.min(100, (cart.total / cart.budget) * 100) + "%",
                    }}
                  />
                </div>
                <small>
                  {money(cart.headroom)} left of your {money(cart.budget)} limit
                  · about {cart.eta_minutes} min ({source(cart.location_source)}
                  )
                </small>
              </div>
              {cart.issues.length > 0 && (
                <p role="alert" className="alert">
                  Remove conflicting items or update preferences:{" "}
                  {cart.issues.join(", ").replaceAll("_", " ")}.
                </p>
              )}
              <button
                className="primary block"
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
          <section className="keeps" aria-labelledby="keeps-title">
            <h3 id="keeps-title">Genie always keeps to</h3>
            <Rules
              p={p}
              edit={() => {
                close();
                preferences();
              }}
            />
          </section>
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
    return (
      <p role="status" className="opening">
        {error || "Opening Twiggy…"}
      </p>
    );
  return profile ? (
    <Genie p={profile} update={update} signout={() => update(null)} />
  ) : (
    <div className="entry">
      <header className="entry-brand">
        <Logo />
        <p className="intro-title">
          Say what you feel like eating. Genie orders only what fits your rules.
        </p>
        <p className="intro-sub">
          Your diet, allergies and budget are checked by the ordering service on
          every dish, not left to the AI. Ask in English or Hinglish.
        </p>
      </header>
      <main className="entry-main">
        <Account saved={update} />
      </main>
      <aside className="entry-example" aria-labelledby="sample-title">
        <Sample />
      </aside>
      <footer className="entry-fine">
        A simulated service: no payment is taken and nothing is delivered.
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
