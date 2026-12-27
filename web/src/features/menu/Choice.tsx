import { useId } from "react";
import { Clock3, Check, ChevronDown, Flame, Plus, Star } from "lucide-react";
import type { Profile, Item } from "../../../../shared/contracts.ts";
import { money } from "../../lib/format.ts";
import { Action } from "../../components/ui/Action.tsx";
import { Diet, diets } from "../../components/ui/Diet.tsx";
import { FoodArt } from "../../components/ui/FoodArt.tsx";

export function Choice({
  i,
  reason,
  inCart = 0,
  p,
  budget,
  onAdd,
  deferArt,
  disabled,
  pending,
}: {
  i: Item;
  reason?: string;
  inCart?: number;
  p: Profile;
  budget: number;
  onAdd: () => void;
  deferArt?: boolean;
  disabled: boolean;
  pending: boolean;
}) {
  const id = useId();
  return (
    <article
      id={"dish-" + i.dish_id}
      className="dish"
      aria-labelledby={id}
      tabIndex={-1}
    >
      <div className="dish-cover">
        <FoodArt name={i.name} defer={deferArt} />
        <span className="rating">
          <Star size={15} aria-hidden fill="currentColor" className="star" />
          <span className="sr-only">Rated</span> {i.rating}
        </span>
      </div>
      <div className="dish-body">
        <h3 id={id} className="dish-name">
          <Diet type={i.veg_type} />
          <span>{i.name}</span>
        </h3>
        <p className="dish-place">
          {i.restaurant.name} · {i.restaurant.cuisine}
        </p>
        <ul className="facts">
          <li>
            <Clock3 size={15} aria-hidden /> {i.eta_minutes} min
          </li>
          <li>
            <Flame size={15} aria-hidden /> Spice {i.spice_level}/5
          </li>
          {i.jain_friendly && <li className="tag">Jain-friendly</li>}
        </ul>
        <p className="allergy">
          {i.allergens.length
            ? "Contains " + i.allergens.join(", ").replaceAll("_", " ")
            : "No allergens listed"}
        </p>
      </div>
      <div className="dish-side">
        <p className="price">
          {money(i.line_total)}
          {i.quantity > 1 && (
            <small>
              {i.quantity} × {money(i.unit_price)}
            </small>
          )}
        </p>
        <Action
          className={inCart ? "add in-cart" : "add"}
          id={"add-" + i.dish_id}
          reason={
            pending
              ? "Adding this dish to your cart."
              : "Wait for your menu and cart to finish updating."
          }
          disabled={disabled}
          aria-busy={pending}
          aria-label={
            "Add " +
            i.name +
            " from " +
            i.restaurant.name +
            (inCart
              ? ". " + inCart + " in cart. Add " + i.quantity + " more."
              : "")
          }
          onClick={onAdd}
        >
          {pending ? (
            <>
              <span className="pulse" aria-hidden />
              Adding…
            </>
          ) : inCart ? (
            <span className="added" key={inCart}>
              <span aria-hidden>
                <Check size={17} strokeWidth={2.8} />
                <Plus size={17} />
              </span>
              {inCart} in cart
            </span>
          ) : (
            <>
              <Plus size={17} aria-hidden /> Add
            </>
          )}
        </Action>
      </div>
      <details className="why">
        <summary>
          Why this fits <ChevronDown size={16} aria-hidden />
        </summary>
        <ul>
          {reason && <li>{reason}</li>}
          <li>
            {diets[i.veg_type]}
            {i.jain_friendly ? ", Jain-friendly" : ""}
          </li>
          <li>
            {i.quantity} × {money(i.unit_price)}, within your {money(budget)}{" "}
            order limit
          </li>
          <li>
            {p.allergens.length
              ? "No " +
                p.allergens.join(", ").replaceAll("_", " ") +
                " listed. "
              : ""}
            The menu can’t rule out cross-contact.
          </li>
        </ul>
      </details>
    </article>
  );
}
