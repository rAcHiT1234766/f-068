import { Problem } from "../problem.ts";
import { tx } from "../db.ts";
import type { Limits, removableLimits } from "../validation.ts";
import { invalidate } from "./cart.ts";

export type Relax = {
  limit: (typeof removableLimits)[number];
  allergen?: string;
};

// One temporary limit removed; every other limit is kept as it was.
export function without(r: Limits, { limit, allergen }: Relax): Limits {
  if (limit === "all") return {};
  const next = { ...r };
  if (limit === "spice") {
    delete next.min_spice;
    delete next.max_spice;
  } else if (limit === "allergen")
    next.exclude_allergens = (r.exclude_allergens ?? []).filter(
      (a) => a !== allergen,
    );
  else delete next[limit];
  return next;
}

export function holds(r: Limits, { limit, allergen }: Relax) {
  if (limit === "all") return Object.keys(r).length > 0;
  if (limit === "spice")
    return r.min_spice !== undefined || r.max_spice !== undefined;
  if (limit === "allergen")
    return (r.exclude_allergens ?? []).some((a) => a === allergen);
  return r[limit] !== undefined;
}

// Removes one temporary limit from the cart after the user taps it away.
export async function drop(owner: string, version: number, relax: Relax) {
  return tx(async (c) => {
    const {
      rows: [cart],
    } = await c.query(
      "SELECT restrictions FROM carts WHERE owner=$1 AND version=$2 FOR UPDATE",
      [owner, version],
    );
    if (!cart) throw new Problem("CART_CHANGED", "Refresh and try again.");
    await c.query(
      "UPDATE carts SET restrictions=$3::jsonb,version=version+1 WHERE owner=$1 AND version=$2",
      [owner, version, JSON.stringify(without(cart.restrictions, relax))],
    );
    await invalidate(c, owner);
  });
}
// Loosens saved order limits only after an explicit approval of this exact change.
export async function loosen(owner: string, version: number, patch: Limits) {
  return tx(async (c) => {
    const {
      rows: [user],
    } = await c.query("SELECT profile FROM users WHERE id=$1 FOR UPDATE", [
      owner,
    ]);
    if ((patch.max_total ?? 0) > user.profile.budget)
      throw new Problem("BUDGET_EXCEEDED", "Update your profile budget first.");
    const { rowCount } = await c.query(
      "UPDATE carts SET restrictions=restrictions||$3::jsonb,version=version+1 WHERE owner=$1 AND version=$2",
      [owner, version, JSON.stringify(patch)],
    );
    if (!rowCount) throw new Problem("CART_CHANGED", "Refresh and try again.");
    await invalidate(c, owner);
    return version + 1;
  });
}
