import { isDeepStrictEqual } from "node:util";
import { clock, type DB, tx } from "../db.ts";
import { digest, secret } from "../credentials.ts";
import { Problem } from "../problem.ts";
import { combine } from "./policy.ts";
import type { Args, Receipt } from "./tools.ts";
import type { Limits } from "../validation.ts";
import { type Basket, changed, load, price, invalidate, save } from "./cart.ts";
import { status } from "./orders.ts";

export function requiresSecondApproval(total: number) {
  return total > 2000;
}

const invalid = () =>
  new Problem(
    "CONFIRMATION_INVALID",
    "Review the order again to get a fresh confirmation.",
  );

async function snapshot(c: DB, basket: Basket): Promise<Receipt> {
  if (!basket.quantities.size)
    throw new Problem("EMPTY_CART", "Add a dish before checking out.");
  return {
    ...(await price(c, basket)),
    destination: basket.profile.address || basket.profile.city,
    city: basket.profile.city,
  };
}

async function validate(c: DB, basket: Basket, id: string) {
  const {
    rows: [token],
  } = await c.query(
    "SELECT * FROM confirmations WHERE owner=$1 AND digest=$2 AND consumed IS NULL FOR UPDATE",
    [basket.owner, digest(id)],
  );
  if (!token) throw invalid();
  if (token.expires_at <= clock.now())
    throw new Problem(
      "CONFIRMATION_EXPIRED",
      "The quote expired. Review the order again.",
    );
  if (
    token.cart_version !== basket.version ||
    token.profile_version !== basket.profileVersion
  )
    throw changed();
  const receipt = await snapshot(c, basket);
  if (!isDeepStrictEqual(token.snapshot, receipt)) throw changed();
  return { receipt, stage: token.stage };
}

export async function preview(
  c: DB,
  basket: Basket,
  args: Args<"preview_order">,
) {
  if (
    args.expected_version !== undefined &&
    args.expected_version !== basket.version
  )
    throw changed();
  const ack = args.acknowledge_confirmation_id;
  const checked = ack ? await validate(c, basket, ack) : null;
  if (
    checked &&
    (checked.stage !== 1 || !requiresSecondApproval(checked.receipt.total))
  )
    throw invalid();
  const receipt = checked?.receipt ?? (await snapshot(c, basket)),
    stage = ack ? 2 : 1;
  const id = secret(),
    expiry = new Date(
      +clock.now() + Number(process.env.PREVIEW_SECONDS ?? 300) * 1000,
    );
  await invalidate(c, basket.owner);
  await c.query(
    "INSERT INTO confirmations (digest,owner,cart_version,profile_version,snapshot,stage,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [
      digest(id),
      basket.owner,
      basket.version,
      basket.profileVersion,
      receipt,
      stage,
      expiry,
    ],
  );
  const question =
    (stage === 2
      ? "Confirm again to place this order for "
      : requiresSecondApproval(receipt.total)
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

export async function place(c: DB, basket: Basket, args: Args<"place_order">) {
  const { receipt, stage } = await validate(c, basket, args.confirmation_id);
  if (requiresSecondApproval(receipt.total) && stage !== 2)
    throw new Problem(
      "RECONFIRM_REQUIRED",
      "Acknowledge the preview and ask for a second approval.",
    );
  const {
    rows: [row],
  } = await c.query(
    "INSERT INTO orders(owner,checkout,total,receipt,placed_at,updated_at) VALUES($1,$2,$3,$4,$5,$5) RETURNING id",
    [
      basket.owner,
      digest(args.confirmation_id),
      receipt.total,
      receipt,
      clock.now(),
    ],
  );
  basket.quantities.clear();
  basket.rules = {};
  await save(c, basket);
  return status(c, basket.owner, row.id);
}

// A new limit can be chosen after a dish was added. Check the current
// selection before opening an explicit review, without editing the cart.
export async function checkReview(
  owner: string,
  version: number,
  rules: Limits,
) {
  return tx(async (c) => {
    const basket = await load(c, owner);
    if (basket.version !== version) throw changed();
    await price(c, { ...basket, rules: combine(basket.rules, rules) });
  });
}
