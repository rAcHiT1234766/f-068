import { useMemo, useEffect, useState, type ReactNode } from "react";
import { Check, X, SearchX, RotateCcw } from "lucide-react";
import type { Profile, Item, Order } from "../../../../shared/contracts.ts";
import type { Meal } from "../../../../shared/meals.ts";
import { money } from "../../lib/format.ts";
import { Action } from "../../components/ui/Action.tsx";
import { FoodArt } from "../../components/ui/FoodArt.tsx";
import { Choice } from "./Choice.tsx";
import { blank, type Filters, labels } from "./filters.ts";
import { useDishMotion } from "./useDishMotion.ts";
import { type Sort, rankMenu } from "./ranking.ts";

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
  const { sections, selected, results, reasons, repeat } = useMemo(
    () =>
      rankMenu({
        budget,
        personalization: p.personalization,
        orders,
        query,
        items,
        filters,
        home,
        period,
        sort,
        section,
      }),
    [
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
    ],
  );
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
