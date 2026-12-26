import { type DB } from "../db.ts";
import { Problem } from "../problem.ts";
import {
  combine,
  effective,
  issue,
  travel,
  type Store,
  type Dish,
} from "./policy.ts";
import type { Args, Item, Result } from "./tools.ts";
import type { Limits, Profile } from "../validation.ts";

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
  const fallback = "No eligible dishes match these filters.";
  let message = fallback;
  const blocked = new Map<Reason, Tally>();
  const cuisines = new Map<string, number>();
  let matched = 0;
  for (const row of await entries(c, p.city)) {
    const { r, d } = row;
    if (a.restaurant_id && r.id !== a.restaurant_id) continue;
    if (a.restaurant_id && !menuStore)
      menuStore = line(row, 1, dest).restaurant;
    if (a.restaurant_id && !r.is_open) message = r.name + " is closed.";
    if (
      !has(r.cuisine, a.cuisine) ||
      !has(r.name, a.restaurant_name) ||
      // A cuisine word in the query ("dessert") must not read as unavailable.
      (!has(d.name, a.query) &&
        !has(r.name, a.query) &&
        !has(r.cuisine, a.query))
    )
      continue;
    matched++;
    cuisines.set(r.cuisine, (cuisines.get(r.cuisine) ?? 0) + 1);
    const item = line(row, a.quantity, dest);
    const limit: Reason | undefined =
      d.rating < (a.min_rating ?? 0) ||
      r.rating < (a.min_restaurant_rating ?? 0)
        ? "rating"
        : d.price > (a.max_price ?? Infinity)
          ? "price"
          : d.price * a.quantity > limits.max_total!
            ? "budget"
            : undefined;
    if (!limit && !issue(d, r, p, limits, item.eta_minutes)) matches.push(item);
    else {
      const reason = explain(d, r, p, limits, item.eta_minutes, limit);
      const tally = blocked.get(reason) ?? { count: 0, allergens: new Set() };
      tally.count++;
      const nearest =
        reason === "eta"
          ? item.eta_minutes
          : reason === "price"
            ? d.price
            : item.line_total;
      tally.nearest = Math.min(tally.nearest ?? Infinity, nearest);
      if (reason === "allergen")
        for (const x of d.allergens)
          if (limits.exclude_allergens?.includes(x)) tally.allergens.add(x);
      blocked.set(reason, tally);
    }
  }
  if (!matches.length && message === fallback)
    message = why(p.city, a, limits, matched, blocked) ?? fallback;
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
    ...(matches.length
      ? {}
      : {
          blocked: {
            matched,
            reasons: order.filter((r) => blocked.has(r)),
            cuisine: [...cuisines].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null,
          },
        }),
  };
}
type Reason = NonNullable<
  Result<"search_restaurants">["blocked"]
>["reasons"][number];
type Tally = { count: number; nearest?: number; allergens: Set<string> };
// Safety reasons come first so an unsafe dish never reads as nearly allowed.
const order: Reason[] = [
  "allergen",
  "allergen_unknown",
  "diet",
  "closed",
  "spice",
  "eta",
  "budget",
  "price",
  "rating",
];
function explain(
  d: Dish,
  r: Store,
  p: Profile,
  limits: Limits,
  minutes: number,
  limit?: Reason,
): Reason {
  const code = issue(d, { ...r, is_open: true }, p, limits, minutes)?.code;
  if (code === "ALLERGEN_CONFLICT")
    return Array.isArray(d.allergens) ? "allergen" : "allergen_unknown";
  if (code === "DIET_CONFLICT") return "diet";
  if (!r.is_open) return "closed";
  if (code === "SPICE_CONFLICT") return "spice";
  if (code === "ETA_CONFLICT") return "eta";
  return limit!;
}

function why(
  city: string,
  a: Args<"search_restaurants">,
  limits: Limits,
  matched: number,
  blocked: Map<Reason, Tally>,
) {
  const lead = "No eligible dishes match";
  if (!matched) {
    const term = [a.cuisine, a.restaurant_name, a.query]
      .filter(Boolean)
      .join(", ");
    return term
      ? `${lead}: nothing on the ${city} menu matches “${term}”.`
      : undefined;
  }
  const v = (one: boolean, singular: string, plural: string) =>
    one ? singular : plural;
  const phrase = (reason: Reason, t: Tally, one: boolean) => {
    switch (reason) {
      case "allergen":
        return `${v(one, "lists", "list")} ${[...t.allergens].join(" and ")}, which you excluded`;
      case "allergen_unknown":
        return `${v(one, "has", "have")} no allergen information to check`;
      case "diet":
        return limits.diet === "eggetarian"
          ? `${v(one, "contains", "contain")} meat or fish`
          : `${v(one, "is", "are")} not ${limits.diet === "jain" ? "Jain-friendly" : "vegetarian"}`;
      case "closed":
        return `${v(one, "is from a closed restaurant", "are from closed restaurants")}`;
      case "spice":
        return `${v(one, "is", "are")} outside the spice range`;
      case "eta":
        return `${v(one, "arrives", "arrive")} after ${limits.max_eta_minutes} minutes (fastest ${t.nearest})`;
      case "budget":
        return `${v(one, "exceeds", "exceed")} the ₹${limits.max_total} limit${a.quantity > 1 ? " for " + a.quantity : ""} (cheapest ₹${t.nearest})`;
      case "price":
        return `${v(one, "costs", "cost")} more than ₹${a.max_price} each (cheapest ₹${t.nearest})`;
      case "rating":
        return `${v(one, "is", "are")} rated below the minimum`;
    }
  };
  const parts = order
    .filter((r) => blocked.has(r))
    .map((r) => {
      const t = blocked.get(r)!;
      return { text: phrase(r, t, t.count === 1), count: t.count };
    });
  if (parts.length === 1)
    return `${lead}. ${matched === 1 ? "The only matching dish" : `All ${matched} matching dishes`} ${parts[0].text}.`;
  const list = parts.map((x) => `${x.count} ${x.text}`);
  return `${lead}. Of ${matched} matching dishes, ${list.slice(0, -1).join("; ")} and ${list.at(-1)}.`;
}
