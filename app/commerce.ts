import { isDeepStrictEqual } from "node:util";
import { clock, type DB, digest, Problem, secret, tx } from "./db.ts";
import { combine, effective, issue } from "./policy.ts";
import { entries, line, location, search, source } from "./catalog.ts";
import {
  input,
  output,
  type Tool,
  type Args,
  type Result,
  type Cart,
  type Receipt,
} from "./tools.ts";
import type { Profile, Limits } from "./validation.ts";
type Basket = {
  owner: string;
  p: Profile;
  pv: number;
  version: number;
  quantities: Map<string, number>;
  rules: Limits;
};
const changed = () =>
  new Problem(
    "CART_CHANGED",
    "Your basket or profile changed. Refresh and review again.",
  );
const invalid = () =>
  new Problem(
    "CONFIRMATION_INVALID",
    "Review the order again to get a fresh confirmation.",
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
    p: u.profile,
    pv: u.version,
    version: cart.version,
    rules: cart.restrictions,
    quantities: new Map(lines.rows.map((l) => [l.dish_id, l.quantity])),
  };
}
async function price(c: DB, b: Basket, strict = true): Promise<Cart> {
  const { p, rules, quantities, version } = b,
    limits = effective(p, rules),
    dest = await location(c, p);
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
    const i = line(row, quantities.get(row.d.id)!, dest);
    const err = issue(row.d, row.r, p, limits, i.eta_minutes);
    if (err) errors.push(err);
    return i;
  });
  const total = items.reduce((sum, i) => sum + i.line_total, 0),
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
    eta_minutes: Math.max(0, ...items.map((i) => i.eta_minutes)),
    budget,
    headroom: budget - total,
    location_source: source(p),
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
async function save(c: DB, b: Basket) {
  await invalidate(c, b.owner);
  await c.query(
    "UPDATE carts SET version=version+1, restrictions=$2 WHERE owner=$1",
    [b.owner, b.rules],
  );
  await c.query("DELETE FROM lines WHERE owner=$1", [b.owner]);
  if (b.quantities.size)
    await c.query(
      "INSERT INTO lines SELECT $1, * FROM unnest($2::text[],$3::integer[])",
      [b.owner, [...b.quantities.keys()], [...b.quantities.values()]],
    );
}
async function edit(c: DB, b: Basket, a: Args<"add_to_cart">) {
  const { operation: op, dish_id: id, replace_dish_id: old, quantity: q } = a,
    m = b.quantities;
  if (a.expected_version !== undefined && a.expected_version !== b.version)
    throw changed();
  if (
    (op === "swap") !== !!old ||
    (op === "clear") === !!id ||
    ((op === "remove" || op === "clear") && q !== undefined) ||
    (op === "set" && !q)
  )
    throw new Problem(
      "INVALID_EDIT",
      "Check the dish ID, operation and quantity.",
      400,
    );
  if (op === "clear") m.clear();
  else if (op === "remove") {
    if (!m.delete(id!)) throw changed();
  } else {
    let qty = q ?? 1;
    if (old) {
      if (!m.has(old) || old === id) throw changed();
      qty = q ?? m.get(old)!;
      m.delete(old);
    }
    if (op !== "set") qty += m.get(id!) ?? 0;
    if (qty > 99) throw new Problem("INVALID_QUANTITY", "Up to 99 per dish.");
    m.set(id!, qty);
  }
  const rules = { ...b.rules };
  if (
    op === "swap" &&
    (a.order_constraints?.max_spice !== undefined ||
      a.order_constraints?.min_spice !== undefined)
  ) {
    delete rules.min_spice;
    delete rules.max_spice;
  }
  b.rules = m.size ? combine(rules, a.order_constraints ?? {}) : {};
  b.version++;
  const cart = await price(c, b);
  await save(c, b);
  return cart;
}
async function snapshot(c: DB, b: Basket): Promise<Receipt> {
  if (!b.quantities.size)
    throw new Problem("EMPTY_CART", "Add a dish before checking out.");
  return {
    ...(await price(c, b)),
    destination: b.p.address || b.p.city,
    city: b.p.city,
  };
}
async function validate(c: DB, b: Basket, id: string) {
  const {
    rows: [token],
  } = await c.query(
    "SELECT * FROM confirmations WHERE owner=$1 AND digest=$2 AND consumed IS NULL FOR UPDATE",
    [b.owner, digest(id)],
  );
  if (!token) throw invalid();
  if (token.expires_at <= clock.now())
    throw new Problem(
      "CONFIRMATION_EXPIRED",
      "The quote expired. Review the order again.",
    );
  if (token.cart_version !== b.version || token.profile_version !== b.pv)
    throw changed();
  const receipt = await snapshot(c, b);
  if (!isDeepStrictEqual(token.snapshot, receipt)) throw changed();
  return { receipt, stage: token.stage };
}
async function preview(c: DB, b: Basket, a: Args<"preview_order">) {
  if (a.expected_version !== undefined && a.expected_version !== b.version)
    throw changed();
  const ack = a.acknowledge_confirmation_id;
  const checked = ack ? await validate(c, b, ack) : null;
  if (checked && (checked.stage !== 1 || checked.receipt.total <= 2000))
    throw invalid();
  const receipt = checked?.receipt ?? (await snapshot(c, b)),
    stage = ack ? 2 : 1;
  const id = secret(),
    expiry = new Date(
      +clock.now() + Number(process.env.PREVIEW_SECONDS ?? 300) * 1000,
    );
  await invalidate(c, b.owner);
  await c.query(
    "INSERT INTO confirmations (digest,owner,cart_version,profile_version,snapshot,stage,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [digest(id), b.owner, b.version, b.pv, receipt, stage, expiry],
  );
  const question =
    (stage === 2
      ? "Confirm again to place this order for "
      : receipt.total > 2000
        ? "Continue to final confirmation for "
        : "Place this order for ") +
    "₹" +
    receipt.total +
    "?";
  return {
    ...receipt,
    question,
    stage,
    expires_at: expiry.toISOString(),
    confirmation_id: id,
  };
}
async function place(c: DB, b: Basket, a: Args<"place_order">) {
  const { receipt, stage } = await validate(c, b, a.confirmation_id);
  if (receipt.total > 2000 && stage !== 2)
    throw new Problem(
      "RECONFIRM_REQUIRED",
      "Acknowledge the preview and ask for a second approval.",
    );
  const {
    rows: [row],
  } = await c.query(
    "INSERT INTO orders(owner,checkout,total,receipt,placed_at,updated_at) VALUES($1,$2,$3,$4,$5,$5) RETURNING id",
    [b.owner, digest(a.confirmation_id), receipt.total, receipt, clock.now()],
  );
  b.quantities.clear();
  b.rules = {};
  await save(c, b);
  return status(c, b.owner, row.id);
}
const states = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;
const at = [0, 15, 35, 65, 100];
export async function status(
  c: DB,
  owner: string,
  id: string,
  cancel = false,
): Promise<Result<"track_order">> {
  const {
    rows: [o],
  } = await c.query(
    "SELECT * FROM orders WHERE id=$1 AND owner=$2 FOR UPDATE",
    [id, owner],
  );
  if (!o) throw new Problem("UNAVAILABLE", "Order unavailable.", 404);
  const now = clock.now(),
    step = Math.max(
      states.indexOf(o.status),
      at.filter((s) => +o.placed_at + s * 1000 <= +now).length - 1,
      0,
    );
  let next: Result<"track_order">["status"] =
    o.status === "CANCELLED" ? "CANCELLED" : states[step];
  if (cancel) {
    if (step > 1 || next === "CANCELLED")
      throw new Problem(
        "CANCELLATION_WINDOW_CLOSED",
        "Only placed or accepted orders can be cancelled.",
      );
    next = "CANCELLED";
  }
  if (next !== o.status) {
    o.updated_at = cancel ? now : new Date(+o.placed_at + at[step] * 1000);
    await c.query(
      "UPDATE orders SET status=$2, updated_at=$3 WHERE id=$1 AND owner=$4",
      [id, next, o.updated_at, owner],
    );
  }
  return {
    order_id: id,
    status: next,
    placed_at: o.placed_at.toISOString(),
    updated_at: o.updated_at.toISOString(),
    can_cancel: step < 2 && next !== "CANCELLED",
    total: o.total,
    eta_minutes: o.receipt.eta_minutes,
    receipt: o.receipt,
  };
}
// Web search, repeat suggestions and direct cart edits share the current
// conversation's restrictions, including before the first cart write.
async function browserRules(c: DB, b: Basket) {
  const {
    rows: [row],
  } = await c.query(
    "SELECT state->'rules' AS rules FROM conversations WHERE owner=$1",
    [b.owner],
  );
  return combine(b.rules, row?.rules ?? {});
}

// A new limit can be chosen after a dish was added. Check the current
// selection before opening an explicit review, without editing the cart.
export async function checkReview(
  owner: string,
  version: number,
  rules: Limits,
) {
  return tx(async (c) => {
    const b = await load(c, owner);
    if (b.version !== version) throw changed();
    await price(c, { ...b, rules: combine(b.rules, rules) });
  });
}

export async function discover(owner: string) {
  return tx(async (c) => {
    const b = await load(c, owner);
    const rules = await browserRules(c, b);
    // Same bounded city catalogue as search. Filter before serialising so
    // client-side sorting, paging and order history never suggest blocked items.
    const { items, message } = await search(c, b.p, {
      quantity: 1,
      cursor: 0,
      limit: 3000,
      order_constraints: rules,
    });
    return { items, rules, message };
  });
}

export async function run<K extends Tool>(
  owner: string,
  name: K,
  raw: unknown,
  browser = false,
): Promise<Result<K>> {
  const args = input[name].parse(raw);
  return tx(async (c) => {
    const b = await load(c, owner);
    const key = "request_id" in args ? args.request_id : undefined,
      hash = digest(JSON.stringify([name, args]));
    if (key) {
      const {
        rows: [past],
      } = await c.query(
        "SELECT * FROM mutations WHERE owner=$1 AND request_id=$2",
        [owner, key],
      );
      if (past) {
        if (past.fingerprint !== hash)
          throw new Problem(
            "KEY_REUSED",
            "Use a new request ID for each change.",
          );
        return past.result;
      }
    }
    if (
      browser &&
      (name === "search_restaurants" ||
        name === "get_menu" ||
        name === "add_to_cart")
    ) {
      const scoped = args as Args<"search_restaurants" | "add_to_cart">;
      scoped.order_constraints = combine(
        await browserRules(c, b),
        scoped.order_constraints ?? {},
      );
    }
    let data: unknown;
    if (
      browser &&
      (name === "view_cart" ||
        name === "preview_order" ||
        name === "place_order")
    )
      b.rules = await browserRules(c, b);
    switch (name) {
      case "search_restaurants":
      case "get_menu":
        data = await search(c, b.p, args as Args<"search_restaurants">);
        break;
      case "view_cart":
        data = await price(c, b, false);
        break;
      case "add_to_cart":
        data = await edit(c, b, args as Args<"add_to_cart">);
        break;
      case "preview_order":
        data = await preview(c, b, args as Args<"preview_order">);
        break;
      case "place_order":
        data = await place(c, b, args as Args<"place_order">);
        if (browser)
          await c.query(
            "UPDATE conversations SET state=state-'rules'-'pending'-'budget'-'adjust'-'options'-'search',revision=revision+1 WHERE owner=$1",
            [owner],
          );
        break;
      case "track_order":
      case "cancel_order":
        data = await status(
          c,
          owner,
          (args as Args<"track_order">).order_id,
          name === "cancel_order",
        );
        break;
    }
    const result = output[name].parse(data);
    if (key)
      await c.query("INSERT INTO mutations VALUES ($1,$2,$3,$4)", [
        owner,
        key,
        hash,
        result,
      ]);
    return result;
  });
}
