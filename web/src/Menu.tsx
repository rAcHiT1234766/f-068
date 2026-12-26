import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, X, ListFilter, SearchX, RotateCcw } from "lucide-react";
import { Action, useFieldError } from "./controls.tsx";
import type { Item } from "../../app/tools.ts";
import type { Profile } from "../../app/validation.ts";
import { rank, type Meal } from "../../app/meals.ts";
import { Choice } from "./parts.tsx";
import { FoodArt } from "./FoodArt.tsx";
import { money, type Order } from "./api.ts";

export const blank = {
  price: "",
  eta: "",
  cuisine: "",
  rating: "",
  spice: "",
  diet: "",
};
type Filters = typeof blank;
const labels = (f: Filters) => ({
  price: f.price && "Up to " + money(+f.price) + " each",
  eta: f.eta && "Within " + f.eta + " min",
  cuisine: f.cuisine,
  rating: f.rating && f.rating + " stars or higher",
  spice: f.spice,
  diet: f.diet,
});
function matches(i: Item, f: Filters) {
  return (
    (!f.price || i.unit_price <= +f.price) &&
    (!f.eta || i.eta_minutes <= +f.eta) &&
    (!f.cuisine || i.restaurant.cuisine === f.cuisine) &&
    i.rating >= +f.rating &&
    (!f.spice ||
      (f.spice === "Mild"
        ? i.spice_level <= 2
        : f.spice === "Medium"
          ? i.spice_level === 3
          : i.spice_level >= 4)) &&
    (!f.diet ||
      (f.diet === "Vegetarian"
        ? i.veg_type === "veg"
        : f.diet === "Jain-friendly"
          ? i.veg_type === "veg" && i.jain_friendly
          : i.veg_type !== "nonveg"))
  );
}
// The filter dialog always opens the full menu, including any typed search.
function matchingDishes(items: Item[], filters: Filters, query: string) {
  const term = query.trim().toLowerCase();
  return items.filter(
    (i) =>
      matches(i, filters) &&
      (!term ||
        [i.name, i.restaurant.name, i.restaurant.cuisine].some((s) =>
          s.toLowerCase().includes(term),
        )),
  );
}
export function MenuFilters({
  items,
  query,
  filters,
  apply,
  disabled,
}: {
  items: Item[];
  query: string;
  filters: Filters;
  apply: (f: Filters) => void;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const errors = useFieldError();
  const [draft, edit] = useState(filters);
  const [open, setOpen] = useState(false);
  const matchCount = useMemo(
    () => (open ? matchingDishes(items, draft, query).length : 0),
    [open, items, draft, query],
  );
  const count = Object.values(filters).filter(Boolean).length;
  function choices(key: keyof Filters, title: string, options: string[]) {
    return (
      <label className="field">
        <span className="label">{title}</span>
        <select
          value={draft[key]}
          onChange={(e) => edit({ ...draft, [key]: e.target.value })}
        >
          <option value="">Any</option>
          {options.map((v) => (
            <option key={v} value={v}>
              {v}
              {key === "rating" ? " or higher" : ""}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <>
      <Action
        className="quiet filter-open"
        aria-label={count ? "Filters (" + count + ")" : "Filters"}
        title="Filters"
        disabled={disabled}
        reason={
          items.length
            ? undefined
            : "Wait for the menu to load. If it fails, choose Retry."
        }
        onClick={() => {
          edit(filters);
          errors.clear();
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <ListFilter size={18} aria-hidden />
        <span>Filters</span>
        {count ? " (" + count + ")" : ""}
      </Action>
      <dialog
        className="menu-filters"
        ref={dialog}
        aria-labelledby="filter-title"
        onClose={(e) => {
          if (!e.currentTarget.open) setOpen(false);
        }}
      >
        <form
          className="account"
          noValidate
          onInput={errors.clear}
          onSubmit={(e) => {
            e.preventDefault();
            if (
              !errors.validate(e.currentTarget, {
                price:
                  "Enter a whole amount from ₹1 to ₹1,00,000 or clear the field.",
                eta: "Enter 1 to 1,440 whole minutes or clear the field.",
              })
            )
              return;
            dialog.current?.close();
            apply(draft);
          }}
        >
          <button
            className="dismiss"
            type="button"
            aria-label="Close filters"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} aria-hidden />
          </button>
          <div className="account-head">
            <h2 id="filter-title">Menu filters</h2>
            <p>Saved preferences and order limits still apply.</p>
            {query.trim() && <p>Searching for “{query.trim()}”</p>}
          </div>
          <div className="pair">
            {(["price", "eta"] as const).map((key) => (
              <div className="field" key={key}>
                <label htmlFor={errors.inputId(key)} className="label">
                  {key === "price"
                    ? "Max price per dish (₹)"
                    : "Max delivery time (min)"}
                </label>
                <input
                  type="number"
                  {...errors.field(key)}
                  min="1"
                  max={key === "price" ? 100000 : 1440}
                  inputMode="numeric"
                  placeholder="Any"
                  value={draft[key]}
                  onChange={(e) => edit({ ...draft, [key]: e.target.value })}
                />
                {errors.message(key)}
              </div>
            ))}
            {choices(
              "cuisine",
              "Cuisine",
              Array.from(
                new Set(items.map((i) => i.restaurant.cuisine)),
              ).sort(),
            )}
            {choices("rating", "Dish rating", ["3.5", "4", "4.5", "4.8"])}
            {choices("spice", "Spice", ["Mild", "Medium", "Spicy"])}
            {choices("diet", "Diet", [
              "Vegetarian",
              "Jain-friendly",
              "Vegetarian or egg",
            ])}
          </div>
          <div className="account-actions">
            <p role="status" className="filter-count" data-empty={!matchCount}>
              {matchCount ? (
                <>
                  <strong>{matchCount}</strong>{" "}
                  {matchCount === 1 ? "dish matches" : "dishes match"}
                </>
              ) : (
                "No matches. Try a wider range."
              )}
            </p>
            <button
              type="button"
              className="text"
              onClick={() => {
                errors.clear();
                edit(blank);
              }}
            >
              Reset
            </button>
            <button className="primary">Apply filters</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

type Sort = "recommended" | "rating" | "price" | "time";

// Retained cards move to their next slot without replacing buttons or open details.
// Use grid-relative offsets so scrolling and the changing height of filters are ignored.
function useDishMotion(order: string) {
  const grid = useRef<HTMLDivElement>(null);
  const previous = useRef(new Map<Element, { left: number; top: number }>());
  useLayoutEffect(() => {
    const positions = new Map<Element, { left: number; top: number }>();
    const animations: Animation[] = [];
    if (
      grid.current &&
      matchMedia("(prefers-reduced-motion: no-preference)").matches
    ) {
      for (const card of grid.current.querySelectorAll<HTMLElement>(".dish")) {
        const left = card.offsetLeft,
          top = card.offsetTop;
        positions.set(card, { left, top });
        const was = previous.current.get(card);
        if (!was || (was.left === left && was.top === top)) continue;
        // Keep long reorders local, especially in a single column on phones.
        const dx = was.left - left,
          dy = was.top - top;
        const distance = Math.hypot(dx, dy);
        const scale = Math.min(1, 48 / distance);
        animations.push(
          card.animate(
            [
              {
                transform:
                  "translate(" + dx * scale + "px," + dy * scale + "px)",
                opacity: 0.65,
              },
              { transform: "none", opacity: 1 },
            ],
            { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" },
          ),
        );
      }
    }
    previous.current = positions;
    return () => animations.forEach((animation) => animation.cancel());
  }, [order]);
  return grid;
}

export function Menu({
  p,
  items,
  quantities,
  orders,
  reorder,
  period,
  query,
  filters,
  filterControl,
  apply,
  clear,
  preferences,
  disabled,
  adding,
  add,
  budget,
  empty,
  home,
}: {
  p: Profile;
  items: Item[];
  quantities: ReadonlyMap<string, number>;
  orders: Order[];
  reorder?: (order: Order) => void;
  period: Meal;
  query: string;
  filters: Filters;
  filterControl: ReactNode;
  apply: (f: Filters) => void;
  clear: () => void;
  preferences: () => void;
  disabled: boolean;
  adding: string;
  add: (i: Item) => void;
  budget: number;
  empty: string;
  home: boolean;
}) {
  const [sort, sortBy] = useState<Sort>("recommended");
  const [limit, show] = useState(6);
  const [section, choose] = useState("ideas");
  const active = Object.entries(labels(filters)).filter(([, label]) => label);
  // Keep typing and streamed chat updates independent of catalog ranking.
  const { sections, selected, results, reasons, repeat } = useMemo(() => {
    const recent = new Map<string, number>();
    const eligible = matchingDishes(items, filters, query);
    const byId = new Map(eligible.map((i) => [i.dish_id, i]));
    const cuisines = new Map<string, number>();
    let repeat: { order: Order; first: Item; total: number } | undefined;
    if (p.personalization) {
      for (const order of orders) {
        if (order.status !== "DELIVERED") continue;
        const lines = order.receipt.items;
        for (const line of lines)
          recent.set(line.dish_id, (recent.get(line.dish_id) ?? 0) + 1);
        const first = byId.get(lines[0]?.dish_id);
        if (!first) continue;
        const cuisine = first.restaurant.cuisine;
        cuisines.set(cuisine, (cuisines.get(cuisine) ?? 0) + 1);
        if (
          !repeat &&
          lines.length <= 7 &&
          lines.every((line) => byId.has(line.dish_id))
        ) {
          const total = lines.reduce(
            (sum, line) =>
              sum + byId.get(line.dish_id)!.unit_price * line.quantity,
            0,
          );
          if (total <= budget) repeat = { order, first, total };
        }
      }
    }
    // Break ties within the current meal. Preserve the catalogue order
    // for diners without history and for explicit price, time and rating sorts.
    const reasons = new Map<string, string>();
    function preference(i: Item) {
      return (recent.get(i.dish_id) ?? 0) >= 2
        ? 2
        : (cuisines.get(i.restaurant.cuisine) ?? 0) >= 2
          ? 1
          : 0;
    }
    for (const item of eligible) {
      if (preference(item) === 2)
        reasons.set(item.dish_id, "You’ve ordered this dish more than once.");
      else if (preference(item) === 1)
        reasons.set(
          item.dish_id,
          "You’ve ordered " + item.restaurant.cuisine + " food before.",
        );
    }
    const forYou = rank(
      reasons.size
        ? [...eligible].sort((a, b) => preference(b) - preference(a))
        : eligible,
      period,
    );
    const history = [...recent.keys()].flatMap((id) => byId.get(id) ?? []);
    const usual = history
      .filter((i) => recent.get(i.dish_id)! >= 2)
      .sort((a, b) => recent.get(b.dish_id)! - recent.get(a.dish_id)!);
    const sections = [
      {
        key: "ideas",
        title: "For you",
        items: forYou,
      },
      { key: "rating", title: "Top rated", items: eligible },
      {
        key: "deal",
        title: "Under ₹300",
        items: eligible.filter((i) => i.unit_price < 300),
      },
      {
        key: "quick",
        title: "Within 20 min",
        items: eligible
          .filter((i) => i.eta_minutes <= 20)
          .sort((a, b) => a.eta_minutes - b.eta_minutes),
      },
      ...(usual.length
        ? [{ key: "usual", title: "Your usual", items: usual }]
        : []),
      ...(history.length
        ? [{ key: "recent", title: "Recently ordered", items: history }]
        : []),
    ];
    const selected = sections.find((s) => s.key === section) ?? sections[0];
    const list = home
      ? selected.items
      : sort === "recommended"
        ? rank(eligible, period)
        : eligible.sort((a, b) =>
            sort === "price"
              ? a.unit_price - b.unit_price
              : sort === "time"
                ? a.eta_minutes - b.eta_minutes
                : b.rating - a.rating,
          );
    // Give each dish a turn before showing another restaurant's version.
    const seen = new Set<string>();
    const distinct = list.filter((i) => {
      const key = i.name.split(" (")[0];
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const results =
      home && !["usual", "recent"].includes(selected.key) ? distinct : list;
    return { sections, selected, results, reasons, repeat };
  }, [
    budget,
    p.personalization,
    orders,
    query,
    items,
    filters,
    home,
    period,
    sort,
    section,
  ]);
  const visible = results.slice(0, limit);
  const grid = useDishMotion(visible.map((i) => i.dish_id).join(","));
  useEffect(() => {
    show(6);
  }, [filters, query, home, section, sort]);
  const count = results.length;
  return (
    <>
      {home && selected.key === "ideas" && reorder && repeat && (
        <div className="repeat-meal">
          <FoodArt name={repeat.first.name} />
          <div>
            <strong>
              <span className="sr-only">Previous order </span>
              {repeat.order.receipt.items[0].quantity} × {repeat.first.name}
              {repeat.order.receipt.items.length > 1 &&
                " + " + (repeat.order.receipt.items.length - 1) + " more"}
            </strong>
            <small>
              {repeat.first.restaurant.name} · {money(repeat.total)} today
            </small>
          </div>
          <Action
            className="quiet"
            disabled={disabled}
            aria-description="Add this past meal to the cart and check today's prices before confirming."
            onClick={() => reorder(repeat.order)}
          >
            <RotateCcw size={16} aria-hidden />
            Reorder
          </Action>
        </div>
      )}
      {active.length > 0 && (
        <div
          className="limits menu-chips"
          role="group"
          aria-label="Active menu filters"
        >
          <ul>
            {active.map(([key, label]) => (
              <li key={key}>
                <button
                  aria-label={"Remove filter: " + label}
                  onClick={() => apply({ ...filters, [key]: "" })}
                >
                  {label}
                  <X size={15} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <button className="text" onClick={() => apply(blank)}>
            Clear filters
          </button>
        </div>
      )}
      <div className="menu-heading" data-home={home}>
        <div className="results-head">
          <h2 id="results-title" tabIndex={-1}>
            {home
              ? period.charAt(0).toUpperCase() + period.slice(1) + " ideas"
              : query
                ? "Results for “" + query + "”"
                : "All dishes"}
          </h2>
          <span className="result-count" aria-live="polite" aria-atomic="true">
            {count} {count === 1 ? "dish" : "dishes"}
          </span>
          {!home && query && (
            <button className="text" onClick={clear}>
              Clear search
            </button>
          )}
        </div>
        {!home && (
          <div className="sorting">
            <label>
              Sort by{" "}
              <select
                value={sort}
                onChange={(e) => sortBy(e.target.value as Sort)}
              >
                <option value="recommended">Recommended</option>
                <option value="price">Lowest price</option>
                <option value="time">Fastest delivery</option>
                <option value="rating">Highest rated</option>
              </select>
            </label>
          </div>
        )}
        {home && (
          <>
            <label className="collection field">
              <span className="label">Browse dishes</span>
              <select
                value={selected.key}
                onChange={(e) => choose(e.target.value)}
              >
                {sections.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="categories" role="group" aria-label="Browse dishes">
              {sections.map((s) => (
                <button
                  key={s.key}
                  aria-pressed={s.key === selected.key}
                  onClick={() => choose(s.key)}
                >
                  <Check size={15} aria-hidden />
                  {s.title}
                </button>
              ))}
            </div>
          </>
        )}
        {filterControl}
      </div>
      {count > 0 ? (
        <>
          <div ref={grid} className="choices">
            {visible.map((i, index) => (
              <Choice
                key={i.dish_id}
                deferArt={index > 0}
                i={i}
                reason={
                  home && selected.key === "ideas"
                    ? reasons.get(i.dish_id)
                    : undefined
                }
                inCart={quantities.get(i.dish_id)}
                p={p}
                budget={budget}
                pending={adding === i.dish_id}
                disabled={disabled}
                onAdd={() => add(i)}
              />
            ))}
          </div>
          {count > limit && (
            <button
              className="quiet more"
              onClick={() => {
                show(limit + 6);
                requestAnimationFrame(() =>
                  document
                    .querySelectorAll<HTMLElement>(".menu-grid .dish")
                    [limit]?.focus(),
                );
              }}
            >
              Show more dishes
            </button>
          )}
        </>
      ) : (
        <div className="no-results">
          <h3>
            <SearchX size={22} aria-hidden />
            No matching dishes
          </h3>
          <p>
            {!items.length
              ? empty
              : home
                ? "Try another collection or browse all dishes."
                : active.length
                  ? "Remove a filter to see more dishes."
                  : "Try a shorter dish name or search by cuisine."}{" "}
            Your saved preferences and order limits still apply.
          </p>
          <div className="actions">
            {home && (
              <button className="quiet" onClick={() => apply(blank)}>
                Browse all dishes
              </button>
            )}
            {!home && query && (
              <button
                className="quiet"
                onClick={() => document.getElementById("menu-search")?.focus()}
              >
                Edit search
              </button>
            )}
            {active.length > 0 && (
              <button className="quiet" onClick={() => apply(blank)}>
                Reset menu filters
              </button>
            )}
            <button className="text" onClick={preferences}>
              Change preferences
            </button>
          </div>
        </div>
      )}
    </>
  );
}
