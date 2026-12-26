import type { Item } from "../../../../shared/contracts.ts";
import { money } from "../../lib/format.ts";

export const blank = {
  price: "",
  eta: "",
  cuisine: "",
  rating: "",
  spice: "",
  diet: "",
};
export type Filters = typeof blank;
export const labels = (f: Filters) => ({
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
export function matchingDishes(items: Item[], filters: Filters, query: string) {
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
