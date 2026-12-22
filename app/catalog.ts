import { type DB, Problem } from "./db.ts";
import {
  combine,
  effective,
  issue,
  travel,
  type Store,
  type Dish,
} from "./policy.ts";
import type { Args, Item, Result } from "./tools.ts";
import type { Profile } from "./validation.ts";
export type Entry = { d: Dish; r: Store };
export const source = (p: Profile) =>
  p.lat === null ? ("city_estimate" as const) : ("coordinates" as const);
export async function location(
  c: DB,
  p: Profile,
): Promise<{ lat: number; lng: number }> {
  if (p.lat !== null && p.lng !== null) return { lat: p.lat, lng: p.lng };
  return (
    await c.query(
      "SELECT avg(lat) lat,avg(lng) lng FROM restaurants WHERE city=$1",
      [p.city],
    )
  ).rows[0];
}
export async function entries(c: DB, key: string | string[]) {
  const lock = Array.isArray(key);
  const sql =
    "SELECT to_jsonb(d) d,to_jsonb(r)-'description' r FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE " +
    (lock
      ? "d.id=ANY($1) ORDER BY d.id FOR SHARE OF d,r"
      : "r.city=$1 LIMIT 3000");
  return (await c.query<Entry>(sql, [key])).rows;
}
export function line(
  { d, r }: Entry,
  quantity: number,
  to: { lat: number; lng: number },
): Item {
  const { id, price, ...attrs } = d;
  return {
    ...attrs,
    dish_id: id,
    unit_price: price,
    quantity,
    line_total: price * quantity,
    eta_minutes: d.prep_minutes + travel(r, to),
    restaurant: {
      id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      city: r.city,
      is_open: r.is_open,
      open_hours: r.open_hours,
      price_band: r.price_band,
      rating: r.rating,
    },
  };
}
const has = (s: string, query?: string) =>
  !query || s.toLowerCase().includes(query.toLowerCase());
export async function search(
  c: DB,
  p: Profile,
  a: Args<"search_restaurants"> & { restaurant_id?: string },
): Promise<Result<"search_restaurants">> {
  if (a.city && a.city !== p.city)
    throw new Problem(
      "CITY_MISMATCH",
      "Update your delivery city before searching there.",
    );
  const limits = effective(
    p,
    combine(
      a.order_constraints ?? {},
      {
        diet: a.diet,
        exclude_allergens: a.exclude_allergens,
        max_eta_minutes: a.max_eta_minutes,
        min_spice: a.min_spice,
        max_spice: a.max_spice,
      },
      { diet: a.jain_friendly ? "jain" : a.veg_only ? "veg" : undefined },
    ),
  );
  const dest = await location(c, p);
  const matches: Item[] = [];
  let menuStore: Item["restaurant"] | undefined;
  let message = "No eligible dishes match these filters.";
  for (const row of await entries(c, p.city)) {
    const { r, d } = row;
    if (a.restaurant_id && r.id !== a.restaurant_id) continue;
    if (a.restaurant_id && !menuStore)
      menuStore = line(row, 1, dest).restaurant;
    if (a.restaurant_id && !r.is_open) message = r.name + " is closed.";
    if (
      !has(r.cuisine, a.cuisine) ||
      !has(r.name, a.restaurant_name) ||
      (!has(d.name, a.query) && !has(r.name, a.query))
    )
      continue;
    if (
      d.rating < (a.min_rating ?? 0) ||
      r.rating < (a.min_restaurant_rating ?? 0) ||
      d.price > (a.max_price ?? Infinity) ||
      d.price * a.quantity > limits.max_total!
    )
      continue;
    const item = line(row, a.quantity, dest);
    if (!issue(d, r, p, limits, item.eta_minutes)) matches.push(item);
  }
  matches.sort(
    (a, b) =>
      b.rating - a.rating ||
      a.eta_minutes - b.eta_minutes ||
      a.unit_price - b.unit_price ||
      a.dish_id.localeCompare(b.dish_id),
  );
  const end = a.cursor + a.limit,
    items = matches.slice(a.cursor, end);
  const restaurants = [
    ...new Map(items.map((i) => [i.restaurant_id, i.restaurant])).values(),
  ].map((r) => ({
    ...r,
    dish_ids: items
      .filter((i) => i.restaurant_id === r.id)
      .map((i) => i.dish_id),
  }));
  if (menuStore && !restaurants.length)
    restaurants.push({ ...menuStore, dish_ids: [] });
  return {
    restaurants,
    items,
    location_source: source(p),
    message: items.length ? "Eligible matches" : message,
    next_cursor: matches.length > end ? end : null,
  };
}
