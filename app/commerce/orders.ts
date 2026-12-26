import { clock, type DB, tx, db } from "../db.ts";
import { Problem } from "../problem.ts";
import type { Result } from "./tools.ts";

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

export async function listOrders(owner: string) {
  return tx(async (c) => {
    const ids = await c.query(
      "SELECT id FROM orders WHERE owner=$1 ORDER BY placed_at DESC LIMIT 30",
      [owner],
    );
    const orders = [];
    for (const row of ids.rows) orders.push(await status(c, owner, row.id));
    return orders;
  });
}

// A text cancellation must identify exactly one recent, active order.
export async function uniqueActiveOrder(
  owner: string,
): Promise<string | undefined> {
  const { rows } = await db.query(
    "SELECT id FROM orders WHERE owner=$1 AND status NOT IN ('DELIVERED','CANCELLED') AND placed_at>now()-interval '100 seconds' LIMIT 2",
    [owner],
  );
  return rows.length === 1 ? rows[0].id : undefined;
}
