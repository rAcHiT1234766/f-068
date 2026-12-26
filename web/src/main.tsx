import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import type { PickAnswer } from "../../app/followups.ts";
import {
  BookOpen,
  ArrowRight,
  Clock3,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Flame,
  Leaf,
  Timer,
  LogOut,
  MessageCircle,
  ArrowUp,
  MapPin,
  Mic,
  Minus,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume2,
  Wallet,
  WifiOff,
  RefreshCw,
  X,
} from "lucide-react";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/fraunces/opsz-italic.css";
import "@fontsource-variable/manrope";
import "./style.css";
import "./theme.ts";
import { Account, Bowl, Logo } from "./Profile.tsx";
import { FoodArt } from "./FoodArt.tsx";
import { Action } from "./controls.tsx";
import {
  cartIssue,
  explain,
  chat,
  request,
  money,
  type Preview,
  type Order,
} from "./api.ts";
import {
  Choice,
  Comparison,
  CheckoutProgress,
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
  useDictation,
  useNarration,
} from "./voice.ts";
import { Menu, MenuFilters, blank } from "./Menu.tsx";
import { meal } from "../../app/meals.ts";
import type { Limits, Profile } from "../../app/validation.ts";
import type { Cart, Item } from "../../app/tools.ts";

type Message = {
  role: "user" | "assistant";
  text: string;
  followUp?: PickAnswer;
  items?: Item[];
  trace?: Trace[];
};
function isComparison(m: Message) {
  return (
    m.followUp === "compare" ||
    m.followUp === "fastest" ||
    m.followUp === "cheapest"
  );
}
function spokenReply(m: Message) {
  if (isComparison(m)) return m.text;
  const dishes = m.items
    ?.filter((i) => !m.text.includes(i.name))
    .map(
      (i) =>
        i.name +
        " from " +
        i.restaurant.name +
        ", " +
        money(i.line_total) +
        ", about " +
        i.eta_minutes +
        " minutes.",
    );
  return [m.text, ...(dishes ?? [])].join(" ");
}
type Session = {
  id: string;
  revision: number;
  messages: Message[];
  preview?: Preview;
  budgetQuestion?: string;
  budgetChange?: { dish_id: string; quantity: number; version: number };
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

/** What the service enforces on every search and order, stated plainly. */
function Rules({ p }: { p: Profile }) {
  return (
    <div className="rules">
      <h2>Saved preferences</h2>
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
          {money(p.budget)} budget
        </li>
      </ul>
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
const starters: [string, string, Record<string, unknown>, typeof Flame][] = [
  [
    "Spicy veg under ₹300",
    "Within 30 min",
    { diet: "veg", min_spice: 4, max_total: 299, max_eta_minutes: 30 },
    Flame,
  ],
  ["Mild & Jain-friendly", "Spice 0–2", { diet: "jain", max_spice: 2 }, Leaf],
  ["Within 25 min", "Quick picks", { max_eta_minutes: 25 }, Timer],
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
  const [catalog, setCatalog] = useState<{
    items: Item[];
    rules: Limits;
    message: string;
  }>();
  const [query, setQuery] = useState(""),
    [term, find] = useState("");
  const [filters, filter] = useState(blank);
  const [searching, search] = useState(false);
  const [view, display] = useState<"home" | "menu" | "reply">("home");
  const target = useRef("");
  const [lastOrder, track] = useState("");
  const [menuError, menuFailed] = useState(false);
  const [error, fail] = useState(""),
    [loading, busy] = useState(false),
    [live, online] = useState<boolean>();
  const [offline, disconnected] = useState(!navigator.onLine);
  const [stale, needsRefresh] = useState(false);
  const [ordersError, ordersFailed] = useState(false);
  const [ordersPending, readingOrders] = useState(false);
  const orderRequest = useRef(0);
  const locked = loading || offline || stale || !session;
  const [adding, setAdding] = useState("");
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
  const [prefsKey, resetPreferences] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [picks, keepPicks] = useState<Message>();
  const [notice, notify] = useState<"" | "added" | "saved">("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => notify(""), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [draft, compose] = useState("");
  const asking = live === true && !searching;
  const inputId = asking ? "composer" : "menu-search";
  const dialog = useRef<HTMLDialogElement>(null),
    history = useRef<HTMLDialogElement>(null),
    abort = useRef<AbortController | null>(null),
    sheet = useRef<HTMLDialogElement>(null);
  // True while the composer holds dictated text the user has not typed over.
  const voiced = useRef(false);
  const {
    enabled,
    change: setSummary,
    playing,
    play,
    stop: stopSpeaking,
  } = useNarration();
  const pendingRead = useRef<string | undefined>(undefined);
  const dictation = useDictation(
    (text) => {
      voiced.current = true;
      compose(text);
    },
    (message) => message && fail(message),
    stopSpeaking,
  );
  function listen(id: string, text: string, label: string) {
    if (!canSpeak || !text.trim()) return null;
    const active = playing === id;
    return (
      <Action
        type="button"
        className="listen"
        aria-label={active ? "Stop reading " + label : "Listen to " + label}
        aria-pressed={active}
        disabled={loading || dictation.listening}
        reason={
          dictation.listening
            ? "Stop the microphone before playing a reply."
            : undefined
        }
        onClick={() => (active ? stopSpeaking() : play(id, text))}
      >
        {active ? (
          <Square size={15} fill="currentColor" aria-hidden />
        ) : (
          <Volume2 size={17} aria-hidden />
        )}
        {active ? "Stop" : "Listen"}
      </Action>
    );
  }
  function send() {
    if (voiced.current && session?.preview && approval.test(draft)) {
      fail("Voice can’t approve an order. Tap Confirm to place it.");
      return;
    }
    turn(draft, undefined, true);
  }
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
  async function refresh() {
    const [cart, session, catalog] = await Promise.all([
      request<Cart>("cart"),
      request<Session>("conversation"),
      request<{ items: Item[]; rules: Limits; message: string }>(
        "discover",
      ).catch(() => undefined),
      loadOrders(),
    ]);
    setCatalog(catalog);
    menuFailed(!catalog);
    setCart(cart);
    needsRefresh(false);
    setSession(session);
    setMessages(session.messages);
  }
  const onUpdate = useCallback((o: Order) => {
    if (o.status === "DELIVERED" || o.status === "CANCELLED") track(o.order_id);
    setOrders((list) => list.map((i) => (i.order_id === o.order_id ? o : i)));
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  function checkGenie() {
    fetch("/ready", { signal: AbortSignal.timeout(8000) })
      .then(async (r) => online(r.ok && !!(await r.json()).model))
      .catch(() => online(false));
  }
  useEffect(() => {
    refresh().catch(() => needsRefresh(true));
    checkGenie();
    return () => abort.current?.abort();
  }, [p]);
  useEffect(() => {
    function lost() {
      disconnected(true);
      needsRefresh(true);
    }
    function connected() {
      disconnected(false);
      checkGenie();
    }
    window.addEventListener("offline", lost);
    window.addEventListener("online", connected);
    return () => {
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", connected);
    };
  }, []);
  function close() {
    sheet.current?.close();
    setCartOpen(false);
  }
  function openCart() {
    stopSpeaking();
    setCartOpen(true);
  }
  // A closing dialog can still be painted. Restore interaction before the
  // browser chooses the initial focus target on each new opening.
  useLayoutEffect(() => {
    if (cartOpen) sheet.current?.showModal();
  }, [cartOpen]);
  function focus(selector: string) {
    const element = document.querySelector<HTMLElement>(selector);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: no-preference)")
        .matches
        ? "smooth"
        : "instant",
      block:
        selector === "#results-title" ||
        selector === "#reply" ||
        selector === ".quote"
          ? "start"
          : "nearest",
    });
  }
  function switchMode(menu: boolean) {
    stopSpeaking();
    dictation.stop();
    search(menu);
    requestAnimationFrame(() => focus(menu ? "#menu-search" : "#composer"));
  }
  function showMenu(
    value: string,
    next = filters,
    targetId = "#results-title",
  ) {
    stopSpeaking();
    dictation.stop();
    search(true);
    setQuery(value);
    find(value.trim());
    filter(next);
    display("menu");
    requestAnimationFrame(() => focus(targetId));
  }
  function home() {
    stopSpeaking();
    dictation.stop();
    setQuery("");
    find("");
    filter(blank);
    display("home");
    search(false);
    requestAnimationFrame(() => focus("#genie-title"));
  }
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
    history.current?.close();
    turn("Order again from " + (o.receipt.items[0]?.restaurant.name ?? ""), {
      action: "reorder",
      order_id: o.order_id,
      expected_version: cart?.version,
    });
  }
  const rules = catalog?.rules ?? session?.rules;
  const limits = chips(rules, p);
  const budget = Math.min(rules?.max_total ?? p.budget, p.budget);
  // A removed chip takes focus with it; hand it to the next chip instead.
  const refocus = useRef<number | null>(null);
  useEffect(() => {
    if (loading || refocus.current === null) return;
    const left = document.querySelectorAll<HTMLElement>(
      ".order-limits li button",
    );
    (
      left[Math.min(refocus.current, left.length - 1)] ??
      document.getElementById(inputId)
    )?.focus();
    refocus.current = null;
  }, [loading, session, inputId]);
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
  function turn(
    message: string,
    control?: Record<string, unknown>,
    fromInput = false,
  ) {
    if (!session || locked || !message.trim()) return;
    stopSpeaking();
    dictation.stop();
    const kind = control?.action;
    if (kind !== "cart") keepPicks(undefined);
    else if (view === "reply" && messages.at(-1)?.items?.length)
      keepPicks(messages.at(-1));
    notify("");
    if (kind === "preview" || kind === "reorder") search(false);
    if (
      kind !== "cart" &&
      kind !== "cancel" &&
      !(kind === "relax" && view === "menu")
    )
      display("reply");
    if (kind === "cart") {
      if (control?.operation === "add") setAdding(String(control.dish_id));
      target.current =
        control?.operation === "add"
          ? "#add-" + String(control.dish_id)
          : control?.operation === "set"
            ? "#line-" +
              String(control.dish_id) +
              " .quantity button:enabled:" +
              (Number(control.quantity) <
              (cart?.items.find((i) => i.dish_id === control.dish_id)
                ?.quantity ?? 0)
                ? "first-child"
                : "last-child")
            : "#results";
    } else
      target.current =
        kind === "cancel" ? ".tracking" : kind === "relax" ? "" : "#reply";
    if (kind === "cancel") track(String(control?.order_id));
    if (kind !== "cart") close();
    announce("");
    const controller = new AbortController();
    abort.current = controller;
    let reply: Message = { role: "assistant", text: "", trace: [] };
    const prior: Message[] = [...messages, { role: "user", text: message }];
    setMessages([...prior, reply]);
    let previewed: Preview | undefined;
    let failed = false;
    void action(async () => {
      await chat(
        {
          message,
          control,
          conversation_id: session.id,
          revision: session.revision,
        },
        AbortSignal.any([controller.signal, AbortSignal.timeout(58000)]),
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
            case "order_placed":
              track((event.order as Order).order_id);
              target.current = ".tracking";
              break;
            case "cart_updated":
              setCart(event.cart as Cart);
              break;
            case "candidates":
              reply = {
                ...reply,
                items: event.items as Item[],
                followUp: event.followUp as PickAnswer | undefined,
              };
              break;
            case "preview_ready":
              previewed = event.preview as Preview;
              break;
            case "error":
              failed = true;
              fail(explain(event.code, String(event.message)));
              break;
          }
          setMessages([...prior, reply]);
        },
      );
      // Leave the original draft editable on interruption. A newer draft, even
      // one composed while waiting, must never be cleared by an earlier reply.
      if (fromInput && !failed)
        compose((current) => (current === message ? "" : current));
      if (failed) return;
      // Screen-reader announcements stay independent of optional audio.
      const summary = previewed ? readBack(previewed) : reply.text;
      announce(
        "Genie: " +
          summary +
          (reply.items?.length ? " " + reply.items.length + " dishes." : ""),
      );
      pendingRead.current = enabled ? previewed?.expires_at : undefined;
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
  const quantities = new Map(
    cart?.items.map((item) => [item.dish_id, item.quantity]),
  );
  const preview =
    session?.preview &&
    Date.parse(session.preview.expires_at) > time &&
    session.preview.version === cart?.version
      ? session.preview
      : undefined;
  const period = meal(new Date());
  // Speak only a newly requested review once it matches the refreshed cart.
  // Restoring the page, editing preferences and ordinary searches stay quiet.
  useEffect(() => {
    if (loading || !pendingRead.current) return;
    const requested = pendingRead.current;
    pendingRead.current = undefined;
    if (
      enabled &&
      preview?.expires_at === requested &&
      !error &&
      !dictation.listening &&
      !document.querySelector("dialog[open]")
    )
      play("review", readBack(preview));
  }, [preview, loading, enabled, error, dictation.listening, play]);
  useEffect(() => {
    if (!preview && playing === "review") stopSpeaking();
  }, [preview, playing, stopSpeaking]);
  // Keep the current picks in place during an add. The selected button shows progress.
  const reply = picks ?? (adding ? session?.messages : messages)?.at(-1);
  const active = orders.filter(
    (o) =>
      !["DELIVERED", "CANCELLED"].includes(o.status) ||
      o.order_id === lastOrder,
  );
  const decision = session?.adjustQuestion
    ? (["Keep my limits", "Allow this change"] as const)
    : session?.budgetQuestion
      ? (["Keep limit", "Approve new limit"] as const)
      : undefined;
  const proposal = session?.budgetChange;
  const proposedItem =
    proposal && cart?.version === proposal.version
      ? cart.items.find((i) => i.dish_id === proposal.dish_id)
      : undefined;

  useEffect(() => {
    if (loading || !target.current) return;
    if (offline || stale) {
      target.current = "";
      focus(".connection");
      return;
    }
    // Keep the same card in view after adding a dish.
    if (target.current.startsWith("#add-") && !error && !decision && !preview) {
      const button = document.querySelector<HTMLElement>(target.current);
      if (document.activeElement === document.body)
        button?.focus({ preventScroll: true });
      // The first item expands the mobile navigation over the last visible row.
      const nav = document.querySelector(".bar nav");
      if (
        button &&
        nav &&
        document.activeElement === button &&
        getComputedStyle(nav).position === "fixed" &&
        button.getBoundingClientRect().bottom > nav.getBoundingClientRect().top
      ) {
        button.scrollIntoView({ block: "nearest", behavior: "instant" });
      }
      if (cart && n) notify("added");
      target.current = "";
      return;
    }
    if (sheet.current?.open) {
      if (!decision && !preview && (error || !n)) {
        sheet.current
          .querySelector<HTMLElement>(error ? "[role=alert]" : ".close")
          ?.focus();
        target.current = "";
        return;
      }
      if (n && !error && !decision && !preview) {
        focus(
          target.current !== "#results" &&
            document.querySelector(target.current)
            ? target.current
            : ".cart .quantity button:enabled",
        );
        target.current = "";
        return;
      }
      close();
    }
    const selector = error
      ? "#failure"
      : preview
        ? ".quote"
        : decision
          ? ".decision"
          : target.current;
    target.current = "";
    focus(document.querySelector(selector) ? selector : "#results");
  }, [loading, session, error, preview, decision, n, cart, offline, stale]);
  const showReply = view === "reply" || !!preview || !!decision;
  const hasMessage =
    showReply &&
    reply &&
    reply.text !== preview?.question &&
    !decision &&
    reply.text !== error;
  const available = useMemo(
    () => new Set(catalog?.items.map((i) => i.dish_id)),
    [catalog],
  );
  const suggestions =
    reply?.items?.filter((i) => available.has(i.dish_id)) ?? [];
  const add = (i: Item) => change(i.dish_id, i.quantity, "add");
  const cartFixes = cart
    ? [...new Set(cart.issues)].map((code) => cartIssue(code, -cart.headroom))
    : [];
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
    <div role="alert" className="connection" tabIndex={-1}>
      {offline ? (
        <WifiOff size={20} aria-hidden />
      ) : (
        <RefreshCw size={20} aria-hidden />
      )}
      <div>
        <strong>{offline ? "You’re offline" : "Check for updates"}</strong>
        <p>
          {offline
            ? "Your draft stays here. Reconnect to update your cart or place an order."
            : "Refresh your cart and orders before continuing. This won’t resend your request."}
        </p>
      </div>
      {!offline && (
        <Action
          className="quiet"
          disabled={loading}
          onClick={() => {
            checkGenie();
            target.current = cartOpen ? ".cart-panel .close" : "#" + inputId;
            void action();
          }}
        >
          {loading ? "Refreshing…" : "Refresh"}
        </Action>
      )}
    </div>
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
      <a className="skip" tabIndex={0} href={"#" + inputId}>
        Skip to {asking ? "message box" : "menu search"}
      </a>
      <a className="skip" tabIndex={0} href="#results">
        Skip to results
      </a>
      {n > 0 && (
        <button className="skip" onClick={openCart}>
          Skip to cart
        </button>
      )}
      <header className="top">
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
            <ChevronDown size={15} aria-hidden />
          </button>
          <nav
            aria-label="Menu and account"
            data-basket={n > 0 && !preview && !decision}
          >
            <Action
              aria-current={view === "home" ? "page" : undefined}
              disabled={loading}
              onClick={home}
            >
              {view === "home" ? (
                <Check size={20} strokeWidth={2.7} aria-hidden />
              ) : (
                <Compass size={20} aria-hidden />
              )}
              Discover
            </Action>
            <Action
              aria-current={view === "menu" ? "page" : undefined}
              disabled={loading}
              onClick={() => showMenu("", blank, "#genie-title")}
            >
              {view === "menu" ? (
                <Check size={20} strokeWidth={2.7} aria-hidden />
              ) : (
                <BookOpen size={20} aria-hidden />
              )}
              Full menu
            </Action>
            <button aria-label="Your orders" onClick={pastOrders}>
              <ReceiptText size={20} aria-hidden />
              Orders
            </button>
            <button aria-label="Profile and preferences" onClick={preferences}>
              <SlidersHorizontal size={20} aria-hidden />
              <span className="prefs-label">Preferences</span>
              <span className="prefs-short">Profile</span>
            </button>
            <Action
              id="cart-trigger"
              className={n ? "primary cartbar" : "cartbar"}
              disabled={loading || !cart}
              reason={
                !cart
                  ? "Wait for the cart to load. If loading fails, choose Refresh."
                  : undefined
              }
              onClick={openCart}
            >
              <ShoppingBag size={20} aria-hidden />
              <span className="cart-label">
                {n ? "Cart (" + n + ")" : "Cart"}
              </span>
              {cart && n > 0 && (
                <>
                  <span className="cart-total" key={cart.total}>
                    {money(cart.total)}
                  </span>
                  <span className="cart-balance">
                    {money(Math.abs(cart.headroom))}{" "}
                    {cart.headroom < 0 ? "over" : "left of"}{" "}
                    {money(cart.budget)}
                  </span>
                  <ChevronRight className="cart-arrow" size={18} aria-hidden />
                </>
              )}
            </Action>
          </nav>
          <Rules p={p} />
          <button
            className="quiet logout"
            onClick={() => {
              dictation.stop();
              stopSpeaking();
              void request("auth/logout", {})
                .then(signout)
                .catch((e) => fail(e.message));
            }}
          >
            <LogOut size={18} aria-hidden /> Sign out
          </button>
        </div>
      </header>

      <dialog
        ref={dialog}
        className="preferences"
        aria-labelledby="prefs-title"
        onClose={() => resetPreferences((k) => k + 1)}
      >
        <button
          aria-label="Close preferences"
          className="dismiss"
          onClick={() => dialog.current?.close()}
        >
          <X size={20} aria-hidden />
        </button>
        <Account
          key={prefsKey}
          current={p}
          titleId="prefs-title"
          summary={canSpeak ? { enabled, change: setSummary } : undefined}
          saved={(v) => {
            dialog.current?.close();
            if (v === p) return;
            // Keep the mounted results, sort and scroll offset while rechecking the menu.
            keepPicks(undefined);
            setSession(undefined);
            if (view === "reply") display("home");
            fail("");
            notify("saved");
            update(v);
          }}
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
          {ordersError && (
            <div role="alert" className="alert">
              <span>
                Couldn’t update your orders. Check your connection and try
                again.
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

      <dialog
        ref={sheet}
        className="cart-panel"
        aria-labelledby="cart-title"
        inert={!cartOpen}
        aria-hidden={!cartOpen}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={(event) => {
          // A close event can arrive after the same dialog was reopened.
          if (!event.currentTarget.open) setCartOpen(false);
        }}
      >
        <div className="cart">
          <div className="cart-head">
            <h2 id="cart-title">
              <ShoppingBag size={22} aria-hidden /> Your order
            </h2>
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
              <h3>Your cart is empty</h3>
              <p>Choose a dish from the menu or ask Genie for ideas.</p>
              <Action
                className="primary"
                disabled={loading}
                onClick={() => {
                  close();
                  showMenu("", blank, "#menu-search");
                }}
              >
                Browse menu <ArrowRight size={17} aria-hidden />
              </Action>
            </div>
          ) : (
            <>
              <CheckoutProgress step="cart" highValue={cart.total > 2000} />
              <div className="from">
                <strong>
                  <Store size={18} aria-hidden />
                  {cart.items[0].restaurant.name}
                </strong>
                <small>
                  <Clock3 size={15} aria-hidden />
                  About {cart.eta_minutes} min ({source(cart.location_source)})
                </small>
              </div>
              <ul className="lines">
                {cart.items.map((i) => (
                  <li key={i.dish_id} id={"line-" + i.dish_id} className="line">
                    <FoodArt name={i.name} />
                    <div className="line-top">
                      <span className="what">
                        <Diet type={i.veg_type} />
                        <span>{i.name}</span>
                      </span>
                      <b className="amount" key={i.line_total}>
                        {money(i.line_total)}
                      </b>
                    </div>
                    <div className="line-bottom">
                      <div className="quantity">
                        <Action
                          disabled={locked || i.quantity === 1}
                          reason={
                            i.quantity === 1
                              ? "One is the minimum. Use Remove to take this dish out of the cart."
                              : undefined
                          }
                          aria-label={"Decrease " + i.name}
                          onClick={() => change(i.dish_id, i.quantity - 1)}
                        >
                          <Minus size={16} aria-hidden />
                        </Action>
                        <span className="count" key={i.quantity}>
                          <span className="sr-only">Quantity </span>
                          {i.quantity}
                        </span>
                        <Action
                          disabled={locked || i.quantity >= 99}
                          reason={
                            i.quantity >= 99
                              ? "The maximum is 99 portions per dish."
                              : undefined
                          }
                          aria-label={"Increase " + i.name}
                          onClick={() => change(i.dish_id, i.quantity + 1)}
                        >
                          <Plus size={16} aria-hidden />
                        </Action>
                      </div>
                      <small>{money(i.unit_price)} each</small>
                      <Action
                        className="remove"
                        disabled={locked}
                        aria-label={"Remove " + i.name}
                        onClick={() => change(i.dish_id, 0, "remove")}
                      >
                        <Trash2 size={16} aria-hidden /> Remove
                      </Action>
                      <small className="quantity-hint">
                        {i.quantity >= 99
                          ? "Maximum of 99 portions per dish."
                          : "Choose 1–99 portions or use Remove."}
                      </small>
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
                  <dd aria-live="polite" aria-atomic="true">
                    <span key={cart.total}>{money(cart.total)}</span>
                  </dd>
                </div>
              </dl>
              <div className="limit" data-over={cart.headroom < 0}>
                <p>
                  <span>
                    <Wallet size={17} aria-hidden />
                    Order limit {money(cart.budget)}
                  </span>
                  <strong>
                    {money(Math.abs(cart.headroom))}{" "}
                    {cart.headroom < 0 ? "over" : "left"}
                  </strong>
                </p>
                <div className="meter" aria-hidden>
                  <span
                    style={{
                      transform:
                        "scaleX(" + Math.min(1, cart.total / cart.budget) + ")",
                    }}
                  />
                </div>
              </div>
              <div className="cart-actions">
                {cartOpen && connection}
                {cartOpen && error && !connection && (
                  <p role="alert" tabIndex={-1} className="alert">
                    {error}
                  </p>
                )}
                {cartFixes.length > 0 && (
                  <div id="cart-fixes" role="alert" className="alert">
                    {cartFixes.map((fix) => (
                      <p key={fix}>{fix}</p>
                    ))}
                  </div>
                )}
                <Action
                  className="primary block"
                  disabled={locked || !!cartFixes.length}
                  aria-describedby={cartFixes.length ? "cart-fixes" : undefined}
                  reason={cartFixes[0]}
                  onClick={() => {
                    if (preview) {
                      close();
                      document.querySelector<HTMLElement>(".quote")?.focus();
                    } else
                      turn("Review my order", {
                        action: "preview",
                        expected_version: cart.version,
                      });
                  }}
                >
                  {loading
                    ? "Updating cart…"
                    : preview
                      ? "Back to confirmation"
                      : "Review order"}
                  {!loading && <ArrowRight size={18} aria-hidden />}
                </Action>
              </div>
            </>
          )}
        </div>
      </dialog>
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

        <div className="discover" data-home={view === "home"}>
          <div className="intro">
            <h1 id="genie-title" tabIndex={-1}>
              What are you craving?
            </h1>
          </div>
          <div className="finder">
            <div className="modes" role="group" aria-label="How to find dishes">
              <Action
                aria-pressed={asking}
                disabled={!live || loading}
                reason={
                  live === undefined
                    ? "Checking whether Genie is available."
                    : !live
                      ? "Genie is offline. Choose Search menu to find dishes."
                      : undefined
                }
                onClick={() => switchMode(false)}
              >
                {asking ? (
                  <Check size={17} aria-hidden />
                ) : (
                  <MessageCircle size={17} aria-hidden />
                )}
                Ask Genie
              </Action>
              <Action
                aria-pressed={!asking}
                disabled={loading}
                onClick={() => switchMode(true)}
              >
                {!asking ? (
                  <Check size={17} aria-hidden />
                ) : (
                  <Search size={17} aria-hidden />
                )}
                Search menu
              </Action>
            </div>
            {!asking ? (
              <form
                className="search"
                role="search"
                aria-label="Find dishes"
                onSubmit={(e) => {
                  e.preventDefault();
                  showMenu(query);
                }}
              >
                <div className="query-field">
                  <label htmlFor="menu-search">Search menu</label>
                  <input
                    type="search"
                    id="menu-search"
                    aria-label="Search menu"
                    value={query}
                    // A late /ready response must not replace a focused search field.
                    onFocus={() => search(true)}
                    onChange={(e) => setQuery(e.target.value)}
                    maxLength={120}
                    placeholder="Dish, restaurant or cuisine"
                    enterKeyHint="search"
                  />
                </div>
                <Action
                  className="primary"
                  disabled={loading || !catalog}
                  reason={
                    !catalog
                      ? "Wait for the menu to load. If it fails, choose Retry."
                      : undefined
                  }
                >
                  Search
                </Action>
              </form>
            ) : (
              <div className="composer">
                <div className="query-field">
                  <label htmlFor="composer">Message Genie</label>
                  <textarea
                    id="composer"
                    aria-label="Message Genie"
                    rows={1}
                    placeholder="Dosa under ₹300"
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
                </div>
                <div className="tools">
                  {engine && (
                    <Action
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
                      disabled={locked}
                      reason={
                        !session
                          ? "Wait for your session to load. If it fails, choose Refresh."
                          : undefined
                      }
                      onClick={() =>
                        dictation.listening
                          ? dictation.stop()
                          : (fail(""), dictation.start(draft))
                      }
                    >
                      <Mic size={20} aria-hidden />
                    </Action>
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
                    <Action
                      aria-label="Send message"
                      className="send primary"
                      disabled={locked || !draft.trim()}
                      reason={
                        !session
                          ? "Wait for Genie to connect."
                          : !draft.trim()
                            ? "Type or dictate a message before sending."
                            : undefined
                      }
                      onClick={send}
                    >
                      <ArrowUp size={20} aria-hidden />
                    </Action>
                  )}
                </div>
              </div>
            )}
          </div>
          {live && dictation.listening && (
            <small className="listening" role="status">
              Listening… Your browser may send this audio to its speech service.
              Twiggy keeps no audio. Check the text, then send.
            </small>
          )}

          {live === false && !connection && (
            <small className="offline">
              Genie chat is offline. You can search the menu and order.{" "}
              <button
                className="text"
                onClick={() => {
                  online(undefined);
                  checkGenie();
                }}
              >
                Retry Genie
              </button>
            </small>
          )}
          <div className="menu-tools">
            <div className="shortcuts">
              {starters.map(([title, note, rules, Icon]) => (
                <Action
                  key={title}
                  className="preset"
                  disabled={locked}
                  reason={
                    !session
                      ? "Wait for your session to load. If it fails, choose Refresh."
                      : undefined
                  }
                  onClick={() =>
                    turn(title, { action: "explore", order_constraints: rules })
                  }
                >
                  <Icon size={17} aria-hidden />
                  <span>
                    {title}
                    <small>{note}</small>
                  </span>
                </Action>
              ))}
            </div>
            {view === "reply" && menuFilters}
          </div>
        </div>
        <div className="feed">
          {limits.length > 0 && (
            <div
              className="limits order-limits"
              role="group"
              aria-label="Limits for this order"
            >
              <span>Limits for this order ({limits.length})</span>
              <ul>
                {limits.map((c, k) => (
                  <li key={c.limit + (c.allergen ?? "")}>
                    <Action
                      disabled={locked || !cart}
                      reason={!cart ? "Wait for your cart to load." : undefined}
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
                    </Action>
                  </li>
                ))}
              </ul>
              {limits.length > 1 && (
                <Action
                  className="text"
                  disabled={locked || !cart}
                  reason={!cart ? "Wait for your cart to load." : undefined}
                  onClick={() => {
                    refocus.current = 0;
                    turn("Clear temporary order limits", {
                      action: "relax",
                      limit: "all",
                      expected_version: cart?.version,
                    });
                  }}
                >
                  Clear order limits
                </Action>
              )}
            </div>
          )}

          {!cartOpen && connection}
          {!cartOpen && error && !connection && (
            <div role="alert" tabIndex={-1} id="failure" className="alert">
              <span>{error}</span>
              <button
                className="text"
                onClick={() => {
                  target.current = "#" + inputId;
                  if (!reply?.text && !decision && !preview && view === "reply")
                    display("home");
                  void action();
                }}
              >
                Refresh
              </button>
              {!!active.length && (
                <button className="text" onClick={pastOrders}>
                  Check orders
                </button>
              )}
              <button
                className="text"
                onClick={() => {
                  fail("");
                  showMenu(query);
                }}
              >
                Browse menu
              </button>
            </div>
          )}
          <section tabIndex={-1} id="results" aria-label="Results">
            {showReply && reply && (
              <div className="reply" id="reply" tabIndex={-1}>
                {hasMessage && (
                  <>
                    <div className="reply-controls">
                      <p className="who">
                        <Bowl />
                        Genie
                      </p>
                      {(!loading || adding) &&
                        listen("reply", spokenReply(reply), "Genie’s reply")}
                    </div>
                    {reply.text ? (
                      <p className="said" lang={lang(reply.text)}>
                        {reply.text}
                      </p>
                    ) : loading && !reply.trace?.length ? (
                      <p className="working">
                        <span className="pulse" aria-hidden />
                        Thinking…
                      </p>
                    ) : null}
                  </>
                )}
                {reply.trace && !preview && !decision && (
                  <Steps trace={reply.trace} />
                )}
                {loading && !asking && (
                  <button
                    className="quiet"
                    onClick={() => abort.current?.abort()}
                  >
                    Stop response
                  </button>
                )}
                {(!loading || adding) &&
                  view === "reply" &&
                  !preview &&
                  !decision &&
                  suggestions.length > 0 && (
                    <>
                      <div className="results-head">
                        <h2>
                          {isComparison(reply) && suggestions.length > 1
                            ? "Dish comparison"
                            : "Genie’s picks"}
                        </h2>
                        <span className="result-count" aria-live="polite">
                          {suggestions.length}{" "}
                          {suggestions.length === 1 ? "dish" : "dishes"}
                        </span>
                      </div>
                      {isComparison(reply) && suggestions.length > 1 && (
                        <Comparison
                          items={suggestions}
                          inspect={(id) => focus("#dish-" + id)}
                        />
                      )}
                      <div
                        className="follow-ups"
                        role="group"
                        aria-label="Ask about these dishes"
                      >
                        {suggestions.length > 1 && !isComparison(reply) && (
                          <Action
                            disabled={locked}
                            onClick={() => turn("Compare these dishes")}
                          >
                            Compare
                          </Action>
                        )}
                        {suggestions.length > 1 && (
                          <Action
                            disabled={locked}
                            onClick={() =>
                              turn(
                                reply.followUp === "fastest"
                                  ? "Which is cheapest?"
                                  : "Which is fastest?",
                              )
                            }
                          >
                            {reply.followUp === "fastest"
                              ? "Cheapest"
                              : "Fastest"}
                          </Action>
                        )}
                        {reply.followUp !== "minimum" && (
                          <Action
                            disabled={locked}
                            onClick={() => turn("Show me cheaper options")}
                          >
                            Spend less
                          </Action>
                        )}
                      </div>
                      <div className="choices">
                        {suggestions.map((i) => (
                          <Choice
                            key={i.dish_id}
                            i={i}
                            inCart={quantities.get(i.dish_id)}
                            p={p}
                            budget={budget}
                            pending={adding === i.dish_id}
                            disabled={locked}
                            onAdd={() => add(i)}
                          />
                        ))}
                      </div>
                    </>
                  )}
                {!loading &&
                  !preview &&
                  !decision &&
                  !suggestions.length &&
                  !error && (
                    <div className="actions">
                      {n > 0 && (
                        <button className="quiet" onClick={openCart}>
                          View cart
                        </button>
                      )}
                      <button className="text" onClick={() => showMenu("")}>
                        Browse menu
                      </button>
                    </div>
                  )}
              </div>
            )}
            {preview && (
              <Quote
                preview={preview}
                listen={listen("review", readBack(preview), "order summary")}
                edit={openCart}
                loading={locked}
                decide={(yes) => turn(yes ? "Yes" : "No")}
              />
            )}
            {decision && (
              <div
                className="decision"
                tabIndex={-1}
                role="group"
                aria-labelledby="decision-note"
              >
                <p id="decision-note">
                  {proposal && proposedItem && (
                    <strong className="proposal">
                      {proposal.quantity} × {proposedItem.name}
                      <small>Current order limit {money(budget)}</small>
                    </strong>
                  )}
                  {session?.adjustQuestion ?? session?.budgetQuestion}
                </p>
                {listen(
                  "decision",
                  session?.adjustQuestion ?? session?.budgetQuestion ?? "",
                  "proposed change",
                )}
                <p>
                  <SlidersHorizontal size={17} aria-hidden />
                  {session?.budgetQuestion
                    ? "Your saved budget stays the same. You’ll review the order before placing it."
                    : "Your limits stay as they are unless you allow this."}
                </p>
                <div className="actions">
                  <Action disabled={locked} onClick={() => turn("No")}>
                    {decision[0]}
                  </Action>
                  <Action
                    className="primary"
                    disabled={locked}
                    onClick={() => turn("Yes")}
                  >
                    {decision[1]}
                  </Action>
                </div>
              </div>
            )}

            {!loading && !!session?.preview && !preview && n > 0 && (
              <p className="note">
                This review has expired or your cart changed. Open the cart and
                choose Review order again.{" "}
                <button className="text" onClick={openCart}>
                  Check cart
                </button>
              </p>
            )}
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
                    p={p}
                    items={catalog.items}
                    quantities={quantities}
                    orders={orders}
                    reorder={
                      cart && !n && !decision && !preview && !ordersError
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
          {cart && n > 0 && !decision && !preview && (
            <Action
              className="primary open-cart"
              onClick={openCart}
              disabled={loading}
            >
              <ShoppingBag size={20} aria-hidden /> Open cart ·{" "}
              {money(cart.total)}
            </Action>
          )}
          {messages.length > 0 && (
            <details
              className="transcript"
              onToggle={(e) => {
                if (!e.currentTarget.open && playing.startsWith("history-"))
                  stopSpeaking();
              }}
            >
              <summary>Conversation history</summary>
              {messages.map((m, k) => (
                <div className={"msg " + m.role} key={k}>
                  <div className="reply-controls">
                    <strong>{m.role === "user" ? "You" : "Genie"}</strong>
                    {m.role === "assistant" &&
                      listen(
                        "history-" + k,
                        spokenReply(m),
                        "Genie’s reply " + Math.ceil((k + 1) / 2),
                      )}
                  </div>
                  <p lang={lang(m.text)}>{m.text}</p>
                  {m.items?.map((i) => (
                    <p key={i.dish_id}>
                      {i.name} · {i.restaurant.name} · {money(i.line_total)}
                    </p>
                  ))}
                  {m.trace && <Steps trace={m.trace} />}
                </div>
              ))}
            </details>
          )}
          <footer className="safety">
            Images are illustrative. Menu information can’t rule out
            cross-contact. Simulated orders only. Nothing is charged.
          </footer>
        </div>
      </main>
    </div>
  );
}
function MenuLoading() {
  return (
    <div className="menu-loading">
      <p role="status">
        <Bowl /> Finding dishes…
      </p>
      <div className="choices" aria-hidden="true">
        {[0, 1, 2].map((key) => (
          <div key={key} className="dish placeholder">
            <div className="dish-cover">
              <div className="food-art" />
            </div>
            <div className="dish-body">
              <span />
              <span />
              <span />
            </div>
            <div className="dish-side">
              <span />
              <span />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
function App() {
  const [profile, update] = useState<Profile | null>(),
    [error, set] = useState("");
  function open() {
    set("");
    request<Profile>("profile")
      .then(update)
      .catch(() => set("Check your connection, then try again."));
  }
  useEffect(() => {
    function expired() {
      update(null);
    }
    window.addEventListener("expired", expired);
    open();
    return () => window.removeEventListener("expired", expired);
  }, []);
  if (profile === undefined)
    return (
      <main className="opening">
        <Bowl />
        {error ? (
          <>
            <h1>Twiggy couldn’t connect</h1>
            <p role="alert">{error}</p>
            <button className="primary" onClick={open}>
              Try again
            </button>
          </>
        ) : (
          <p role="status">Opening Twiggy…</p>
        )}
      </main>
    );
  return profile ? (
    <Genie p={profile} update={update} signout={() => update(null)} />
  ) : (
    <div className="entry">
      <header className="entry-brand">
        <Logo />
        <div className="entry-intro">
          <p>What are you craving?</p>
          <span>Find your next meal with Genie.</span>
        </div>
        <p className="demo-note">
          Simulated orders only. No payments or deliveries.
        </p>
      </header>
      <main className="entry-main">
        <Account saved={update} />
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
