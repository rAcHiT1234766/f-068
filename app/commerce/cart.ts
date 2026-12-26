import { clock, type DB } from "../db.ts";
import { Problem } from "../problem.ts";
import { combine, effective, issue } from "./policy.ts";
import { entries, line, location, source } from "./catalog.ts";
import type { Args, Cart } from "./tools.ts";
import type { Profile, Limits } from "../validation.ts";

export type Basket = {
  owner: string;
  profile: Profile;
  profileVersion: number;
  version: number;
  quantities: Map<string, number>;
  rules: Limits;
};
export const changed = () =>
  new Problem(
    "CART_CHANGED",
    "Your basket or profile changed. Refresh and review again.",
  );

export async function load(c: DB, owner: string): Promise<Basket> {
  const {
    rows: [u],
  } = await c.query(
    "SELECT profile,version FROM users WHERE id=$1 FOR UPDATE",
    [owner],
  );
  if (!u) throw new Problem("UNAUTHORIZED", "Sign in again.", 401);
  const {
    rows: [cart],
  } = await c.query("SELECT * FROM carts WHERE owner=$1 FOR UPDATE", [owner]);
  const lines = await c.query(
    "SELECT dish_id,quantity FROM lines WHERE owner=$1 ORDER BY dish_id",
    [owner],
  );
  return {
    owner,
    profile: u.profile,
    profileVersion: u.version,
    version: cart.version,
    rules: cart.restrictions,
    quantities: new Map(lines.rows.map((l) => [l.dish_id, l.quantity])),
  };
}

export async function price(
  c: DB,
  basket: Basket,
  strict = true,
): Promise<Cart> {
  const { profile, rules, quantities, version } = basket,
    limits = effective(profile, rules),
    dest = await location(c, profile);
  const rows = await entries(c, [...quantities.keys()]);
  if (rows.length !== quantities.size)
    throw new Problem("NO_MATCH", "Choose a valid dish ID.");
  if (new Set(rows.map((row) => row.r.id)).size > 1)
    throw new Problem(
      "RESTAURANT_CONFLICT",
      "Clear your cart before switching restaurants.",
    );
  const errors: Problem[] = [];
  const items = rows.map((row) => {
    const item = line(row, quantities.get(row.d.id)!, dest);
    const err = issue(row.d, row.r, profile, limits, item.eta_minutes);
    if (err) errors.push(err);
    return item;
  });
  const total = items.reduce((sum, item) => sum + item.line_total, 0),
    budget = limits.max_total!;
  if (total > budget)
    errors.push(
      new Problem(
        "BUDGET_EXCEEDED",
        "₹" +
          total +
          " exceeds your ₹" +
          budget +
          " limit. Try a smaller quantity or a cheaper dish.",
      ),
    );
  if (strict && errors.length) throw errors[0];
  return {
    version,
    items,
    restaurant_id: items[0]?.restaurant_id ?? null,
    subtotal: total,
    fees: 0,
    total,
    eta_minutes: Math.max(0, ...items.map((item) => item.eta_minutes)),
    budget,
    headroom: budget - total,
    location_source: source(profile),
    order_constraints: combine(rules) as Cart["order_constraints"],
    issues: errors.map((e) => e.code),
  };
}

export async function invalidate(c: DB, owner: string) {
  await c.query(
    "UPDATE confirmations SET consumed=$2 WHERE owner=$1 AND consumed IS NULL",
    [owner, clock.now()],
  );
}

export async function save(c: DB, basket: Basket) {
  await invalidate(c, basket.owner);
  await c.query(
    "UPDATE carts SET version=version+1, restrictions=$2 WHERE owner=$1",
    [basket.owner, basket.rules],
  );
  await c.query("DELETE FROM lines WHERE owner=$1", [basket.owner]);
  if (basket.quantities.size)
    await c.query(
      "INSERT INTO lines SELECT $1, * FROM unnest($2::text[],$3::integer[])",
      [
        basket.owner,
        [...basket.quantities.keys()],
        [...basket.quantities.values()],
      ],
    );
}

export async function edit(c: DB, basket: Basket, args: Args<"add_to_cart">) {
  const {
      operation: op,
      dish_id: id,
      replace_dish_id: replacedId,
      quantity: requestedQuantity,
    } = args,
    quantities = basket.quantities;
  if (
    args.expected_version !== undefined &&
    args.expected_version !== basket.version
  )
    throw changed();
  if (
    (op === "swap") !== !!replacedId ||
    (op === "clear") === !!id ||
    ((op === "remove" || op === "clear") && requestedQuantity !== undefined) ||
    (op === "set" && !requestedQuantity)
  )
    throw new Problem(
      "INVALID_EDIT",
      "Check the dish ID, operation and quantity.",
      400,
    );
  if (op === "clear") quantities.clear();
  else if (op === "remove") {
    if (!quantities.delete(id!)) throw changed();
  } else {
    let qty = requestedQuantity ?? 1;
    if (replacedId) {
      if (!quantities.has(replacedId) || replacedId === id) throw changed();
      qty = requestedQuantity ?? quantities.get(replacedId)!;
      quantities.delete(replacedId);
    }
    if (op !== "set") qty += quantities.get(id!) ?? 0;
    if (qty > 99) throw new Problem("INVALID_QUANTITY", "Up to 99 per dish.");
    quantities.set(id!, qty);
  }
  const rules = { ...basket.rules };
  if (
    op === "swap" &&
    (args.order_constraints?.max_spice !== undefined ||
      args.order_constraints?.min_spice !== undefined)
  ) {
    delete rules.min_spice;
    delete rules.max_spice;
  }
  basket.rules = quantities.size
    ? combine(rules, args.order_constraints ?? {})
    : {};
  basket.version++;
  const cart = await price(c, basket);
  await save(c, basket);
  return cart;
}
