import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { Problem } from "../problem.ts";
import { checkReview, requiresSecondApproval } from "../commerce/checkout.ts";
import { loosen } from "../commerce/restrictions.ts";
import type { Cart, Result } from "../commerce/tools.ts";
import type { TurnInput } from "./input.ts";
import { clearSelection, type Choices, type TurnContext } from "./state.ts";

const key = process.env.CHAT_KEY
  ? Buffer.from(process.env.CHAT_KEY, "hex")
  : randomBytes(32);
if (key.length !== 32)
  throw Error("CHAT_KEY must be 32 random bytes encoded in hex.");
function seal(id: string, owner: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(owner));
  return Buffer.concat([
    iv,
    cipher.update(id),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}

function open(value: string, owner: string) {
  try {
    const bytes = Buffer.from(value, "base64");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      bytes.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(owner));
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([
      decipher.update(bytes.subarray(12, -16)),
      decipher.final(),
    ]).toString();
  } catch {
    throw new Problem("PREVIEW_LOST", "Please review the cart again.");
  }
}

// The same amount and stage as the service question, in Hinglish.
function hindiQuestion(p: { stage: number; total: number }) {
  return p.stage === 2
    ? `₹${p.total} ka order place karne ke liye dobara confirm karein?`
    : requiresSecondApproval(p.total)
      ? `₹${p.total} ke order ke liye final confirmation par chalein?`
      : `₹${p.total} ka yeh order place karun?`;
}

function present(
  { owner, state, emit, say, hi }: TurnContext,
  preview: Result<"preview_order">,
) {
  const { confirmation_id, ...safe } = preview;
  state.pending = {
    encrypted: seal(confirmation_id, owner),
    preview: safe,
  };
  emit("preview_ready", { preview: safe });
  say(hi ? hindiQuestion(preview) : preview.question);
}

export async function review(ctx: TurnContext, cart: Cart) {
  const { invoke, state, say, tr } = ctx;
  if (cart.items.length)
    present(
      ctx,
      await invoke("preview_order", { expected_version: cart.version }),
    );
  else {
    clearSelection(state);
    say(tr("Your cart is empty.", "Aapka cart khali hai."));
  }
}

export async function previewCart(ctx: TurnContext, version: number) {
  const { state, owner, invoke } = ctx;
  if (state.rules) await checkReview(owner, version, state.rules);
  present(
    ctx,
    await invoke("preview_order", {
      expected_version: version,
    }),
  );
}

async function acceptAdjustment(
  ctx: TurnContext,
  adjust: NonNullable<Choices["adjust"]>,
) {
  const { owner, state, invoke, reply, emit, say } = ctx;
  const expected_version = Object.keys(adjust.patch).length
    ? await loosen(owner, adjust.version, adjust.patch)
    : adjust.version;
  state.rules = { ...state.rules, ...adjust.patch };
  if (adjust.browse) {
    // Recompute with the agreed limit instead of reusing old results.
    const found = await invoke("search_restaurants", {
      ...adjust.search,
      limit: 3,
      order_constraints: state.rules,
    });
    state.options = reply.items = found.items;
    emit("candidates", { items: found.items });
    say(
      found.items.length
        ? "Here are the matches with that change."
        : found.message,
    );
  } else
    await review(
      ctx,
      await invoke("add_to_cart", {
        operation: "add",
        dish_id: adjust.dish_id,
        quantity: adjust.quantity,
        expected_version,
        request_id: randomUUID(),
        order_constraints: state.rules,
      }),
    );
}

async function acceptBudget(
  ctx: TurnContext,
  budget: NonNullable<Choices["budget"]>,
) {
  const { owner, state, invoke } = ctx;
  const expected_version = await loosen(owner, budget.version, {
    max_total: budget.max,
  });
  state.rules = { ...state.rules, max_total: budget.max };
  await review(
    ctx,
    await invoke("add_to_cart", {
      operation: "set",
      dish_id: budget.id,
      quantity: budget.qty,
      expected_version,
      request_id: randomUUID(),
      order_constraints: state.rules,
    }),
  );
}

async function confirmOrder(
  ctx: TurnContext,
  pending: NonNullable<Choices["pending"]>,
) {
  const { owner, invoke, emit, state, say, tr } = ctx;
  const id = open(pending.encrypted, owner);
  if (
    requiresSecondApproval(pending.preview.total) &&
    pending.preview.stage === 1
  )
    present(
      ctx,
      await invoke("preview_order", {
        acknowledge_confirmation_id: id,
      }),
    );
  else {
    const order = await invoke("place_order", {
      confirmation_id: id,
      request_id: randomUUID(),
    });
    emit("order_placed", { order });
    clearSelection(state);
    const number = order.order_id.slice(0, 8);
    say(
      tr(
        `Order #${number} placed for ₹${order.total}.`,
        `Order #${number} ₹${order.total} mein place ho gaya.`,
      ),
    );
  }
}

export async function approve(
  ctx: TurnContext,
  { revision, conversation_id }: TurnInput,
  { adjust, budget, pending }: Choices,
) {
  const { say, tr } = ctx;
  if (revision === undefined || !conversation_id)
    throw new Problem(
      "STALE_REPLY",
      "Refresh the conversation to confirm the latest amount.",
    );

  if (adjust) return acceptAdjustment(ctx, adjust);
  if (budget) return acceptBudget(ctx, budget);
  if (pending) return confirmOrder(ctx, pending);
  say(
    tr(
      "What would you like me to confirm? Review your cart first.",
      "Kya confirm karun? Pehle apna cart review karein.",
    ),
  );
}
