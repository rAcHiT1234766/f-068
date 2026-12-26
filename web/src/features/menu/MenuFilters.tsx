import { useMemo, useRef, useState } from "react";
import { X, ListFilter } from "lucide-react";
import type { Item } from "../../../../shared/contracts.ts";
import { Action } from "../../components/ui/Action.tsx";
import { useFieldError } from "../../hooks/useFieldError.tsx";
import { blank, type Filters, matchingDishes } from "./filters.ts";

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
