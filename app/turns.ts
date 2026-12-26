import { usual } from "./history.ts";
import {
  answerPicks,
  followUp,
  type PickAnswer,
  type Search,
} from "./followups.ts";
import { checkReview } from "./commerce.ts";
import type { Proposal } from "./adjust.ts";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import type { Express, Response } from "express";
import { limit, token } from "./auth.ts";
import { clock, db, Problem, tx, digest } from "./db.ts";
import { connect } from "./mcp.ts";
import {
  output,
  type Cart,
  type Tool,
  type Item,
  type Result,
} from "./tools.ts";
import {
  allergen,
  constraints,
  did,
  quantity,
  type Limits,
  type Profile,
} from "./validation.ts";
import { intent, extract, hinglish } from "./language.ts";
import { combine } from "./policy.ts";
import { plan, type StartModel } from "./plan.ts";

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
const version = z.int().nonnegative();
const turn = z.strictObject({
  message: z.string().trim().min(1).max(1500),
  conversation_id: z.uuid().optional(),
  revision: version.optional(),
  control: z
    .discriminatedUnion("action", [
      z.strictObject({
        action: z.literal("explore"),
        order_constraints: constraints,
      }),
      z.strictObject({
        action: z.literal("preview"),
        expected_version: version,
      }),
      z.strictObject({
        action: z.literal("cart"),
        expected_version: version,
        operation: z.enum(["add", "set", "remove"]),
        dish_id: did,
        quantity: quantity.optional(),
      }),
      z.strictObject({ action: z.literal("cancel"), order_id: z.uuid() }),
      z.strictObject({
        action: z.literal("reorder"),
        order_id: z.uuid(),
        expected_version: version,
      }),
      z.strictObject({
        action: z.literal("relax"),
        limit: z.enum([
          "all",
          "diet",
          "max_total",
          "max_eta_minutes",
          "spice",
          "allergen",
        ]),
        allergen: allergen.optional(),
        expected_version: version,
      }),
    ])
    .optional(),
});
export type TurnControl = NonNullable<z.input<typeof turn>["control"]>;

type Relax = { limit: string; allergen?: string };
// One temporary limit removed; every other limit is kept as it was.
function without(r: Limits, { limit, allergen }: Relax): Limits {
  if (limit === "all") return {};
  const next = { ...r };
  if (limit === "spice") {
    delete next.min_spice;
    delete next.max_spice;
  } else if (limit === "allergen")
    next.exclude_allergens = (r.exclude_allergens ?? []).filter(
      (a) => a !== allergen,
    );
  else delete next[limit as "diet" | "max_total" | "max_eta_minutes"];
  return next;
}
function holds(r: Limits, { limit, allergen }: Relax) {
  if (limit === "all") return Object.keys(r).length > 0;
  if (limit === "spice")
    return r.min_spice !== undefined || r.max_spice !== undefined;
  if (limit === "allergen")
    return (r.exclude_allergens ?? []).some((a) => a === allergen);
  return r[limit as "diet" | "max_total" | "max_eta_minutes"] !== undefined;
}
const dietLimit = {
  jain: "Jain-only",
  veg: "vegetarian-only",
  eggetarian: "vegetarian-or-egg",
  nonveg: "diet",
} as const;
function named(r: Limits, { limit, allergen }: Relax) {
  if (limit === "all") return "all temporary order limits";
  if (limit === "max_total") return `the ₹${r.max_total} order limit`;
  if (limit === "max_eta_minutes")
    return `the ${r.max_eta_minutes}-minute delivery limit`;
  if (limit === "diet") return `the ${dietLimit[r.diet ?? "nonveg"]} limit`;
  if (limit === "allergen")
    return `the “no ${String(allergen).replaceAll("_", " ")}” limit`;
  return "the spice limit";
}
// A past dish is skipped, with the service's reason, when it no longer fits.
const blocks = new Set([
  "ALLERGEN_CONFLICT",
  "DIET_CONFLICT",
  "SPICE_CONFLICT",
  "ETA_CONFLICT",
  "RESTAURANT_CLOSED",
  "BUDGET_EXCEEDED",
  "CITY_MISMATCH",
]);
// The text filters of the latest search, so removing a limit can repeat it.
function lastSearch(tool: Search["tool"], args: Record<string, unknown>) {
  const pick = (k: string) =>
    typeof args[k] === "string" ? (args[k] as string) : undefined;
  return {
    tool,
    query: pick("query"),
    cuisine: pick("cuisine"),
    restaurant_name: pick("restaurant_name"),
    restaurant_id: tool === "get_menu" ? pick("restaurant_id") : undefined,
    quantity: typeof args.quantity === "number" ? args.quantity : undefined,
    max_price: typeof args.max_price === "number" ? args.max_price : undefined,
    min_rating:
      typeof args.min_rating === "number" ? args.min_rating : undefined,
    min_restaurant_rating:
      typeof args.min_restaurant_rating === "number"
        ? args.min_restaurant_rating
        : undefined,
  } satisfies Search;
}
type Trace = { name: Tool; ms: number; summary: string };
type Message = {
  role: "user" | "assistant";
  text: string;
  trace?: Trace[];
  items?: Item[];
  followUp?: PickAnswer;
};
type Pending = {
  encrypted: string;
  preview: Omit<Result<"preview_order">, "confirmation_id">;
};
type State = {
  messages: Message[];
  pending?: Pending;
  rules?: Limits;
  options?: Item[];
  search?: Search;
  budget?: {
    question: string;
    max: number;
    id: string;
    qty: number;
    version: number;
  };
  adjust?: Proposal;
};
// The same amount and stage as the service question, in Hinglish.
function hindiQuestion(p: { stage: number; total: number }) {
  return p.stage === 2
    ? `₹${p.total} ka order place karne ke liye dobara confirm karein?`
    : p.total > 2000
      ? `₹${p.total} ke order ke liye final confirmation par chalein?`
      : `₹${p.total} ka yeh order place karun?`;
}
export type Invoke = <T extends Tool>(
  name: T,
  args: Record<string, unknown>,
) => Promise<Result<T>>;
export type Emit = (type: string, data?: Record<string, unknown>) => void;
function summarize(data: Result<Tool>) {
  if ("status" in data)
    return "Order " + data.status.toLowerCase().replaceAll("_", " ");
  if ("restaurants" in data) return data.items.length + " matching dishes";
  return ("stage" in data ? "Review" : "Cart") + " · ₹" + data.total;
}
function eventWriter(res: Response): Emit {
  const turn = randomUUID();
  let seq = 0;
  res.set({
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  return (type, data = {}) => {
    if (!res.destroyed)
      res.write(JSON.stringify({ ...data, type, turn, seq: ++seq }) + "\n");
  };
}
function gate(row: { id: string; revision: number; state: State }) {
  return {
    id: row.id,
    revision: row.revision,
    messages: row.state.messages ?? [],
    preview: row.state.pending?.preview,
    budgetQuestion: row.state.budget?.question,
    budgetChange: row.state.budget && {
      dish_id: row.state.budget.id,
      quantity: row.state.budget.qty,
      version: row.state.budget.version,
    },
    adjustQuestion: row.state.adjust?.question,
    // Temporary limits for this order; saved preferences apply on top.
    rules: row.state.rules ?? {},
  };
}
// Removes one temporary limit from the cart after the user taps it away.
async function drop(owner: string, version: number, relax: Relax) {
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
    await c.query(
      "UPDATE confirmations SET consumed=$2 WHERE owner=$1 AND consumed IS NULL",
      [owner, clock.now()],
    );
  });
}
// Loosens saved order limits only after an explicit approval of this exact change.
async function loosen(owner: string, version: number, patch: Limits) {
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
    await c.query(
      "UPDATE confirmations SET consumed=$2 WHERE owner=$1 AND consumed IS NULL",
      [owner, clock.now()],
    );
    return version + 1;
  });
}
export function conversationRoutes(app: Express, model?: StartModel) {
  app.get("/api/conversation", async (_, res) => {
    const {
      rows: [row],
    } = await db.query(
      "SELECT id,state,revision FROM conversations WHERE owner=$1",
      [res.locals.user.owner],
    );
    res.json(gate(row));
  });
  app.post("/api/chat", async (req, res) => {
    limit(req, 90);
    const owner: string = res.locals.user.owner;
    const { message, control, conversation_id, revision } = turn.parse(
      req.body,
    );
    const {
      rows: [session],
    } = await db.query(
      `UPDATE conversations SET busy_until=now()+interval '65 seconds',revision=revision+1
 WHERE owner=$1 AND ($2::uuid IS NULL OR id=$2) AND ($3::integer IS NULL OR revision=$3)
 AND (busy_until IS NULL OR busy_until<now()) RETURNING *`,
      [owner, conversation_id, revision],
    );
    if (!session)
      throw new Problem(
        "TURN_CONFLICT",
        "Refresh the conversation and try again.",
      );
    const state: State = { messages: [], ...session.state };
    const question = !control ? followUp(message) : undefined;
    const { pending, budget, adjust } = state;
    delete state.pending;
    delete state.budget;
    delete state.adjust;
    const trace: Trace[] = [];
    const emit = eventWriter(res);
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    const timeout = setTimeout(() => abort.abort(), 50000);
    // Without these, the SDK's 60 s default per request can outlast the turn deadline.
    const bounded = { signal: abort.signal, timeout: 8000 };
    let client: Awaited<ReturnType<typeof connect>> | undefined,
      issued: string | undefined,
      calls = 0;
    const reply: Message = { role: "assistant", text: "", trace };
    const say = (text: string) => {
      reply.text += text;
      emit("assistant_delta", { text });
    };
    try {
      const {
        rows: [u],
      } = await db.query("SELECT profile FROM users WHERE id=$1", [owner]);
      const p: Profile = u.profile;
      issued = await tx((c) => token(c, owner, "internal"));
      const mcp = (client = await connect(issued, undefined, bounded));
      const { tools } = await mcp.listTools(undefined, bounded);
      emit("discovery", { count: tools.length });
      const invoke: Invoke = async <T extends Tool>(
        name: T,
        args: Record<string, unknown>,
      ) => {
        abort.signal.throwIfAborted();
        if (++calls > 10)
          throw new Problem("LIMIT", "Please narrow down your request.");
        const start = performance.now();
        emit("tool_started", { name });
        let summary = "Request failed";
        try {
          const result = await mcp.callTool(
            { name, arguments: args },
            undefined,
            bounded,
          );
          if (result.isError) {
            const first = Array.isArray(result.content)
              ? result.content[0]
              : null;
            let err;
            try {
              err = JSON.parse(first?.text);
            } catch {
              throw new Problem(
                "INVALID_INPUT",
                "Please check the dish and quantity.",
              );
            }
            throw new Problem(err.code, err.message);
          }
          const data = output[name].parse(
            result.structuredContent,
          ) as Result<T>;
          summary = summarize(data);
          if (name === "add_to_cart") emit("cart_updated", { cart: data });
          // Looking up a pick's current price must not replace the diner's search.
          if (
            !question &&
            (name === "search_restaurants" || name === "get_menu")
          )
            state.search = lastSearch(name, args);
          return data;
        } catch (e) {
          if (e instanceof Problem) summary = e.code;
          throw e;
        } finally {
          const entry = {
            name,
            ms: Math.round(performance.now() - start),
            summary,
          };
          trace.push(entry);
          emit("tool_finished", entry);
        }
      };
      // Fixed replies follow the user into Hinglish; the approval gate is unchanged.
      const hi = hinglish(message);
      const tr = (english: string, hindi: string) => (hi ? hindi : english);
      async function present(preview: Result<"preview_order">) {
        const { confirmation_id, ...safe } = preview;
        state.pending = {
          encrypted: seal(confirmation_id, owner),
          preview: safe,
        };
        emit("preview_ready", { preview: safe });
        say(hi ? hindiQuestion(preview) : preview.question);
      }
      async function review(cart: Cart) {
        if (cart.items.length)
          await present(
            await invoke("preview_order", { expected_version: cart.version }),
          );
        else {
          state.rules = {};
          state.options = [];
          delete state.search;
          say(tr("Your cart is empty.", "Aapka cart khali hai."));
        }
      }
      const kind = intent(message);
      const edit = async (
        cart: Cart,
        id: string,
        qty: number,
        inCart = false,
      ) => {
        const item = cart.items.find((i) => i.dish_id === id);
        if (!item)
          throw new Problem("CART_CHANGED", "Choose the current dish again.");
        const projected = cart.total + (qty - item.quantity) * item.unit_price;
        if (
          projected >
            Math.min(cart.budget, state.rules?.max_total ?? cart.budget) &&
          projected <= p.budget
        ) {
          const max = Math.min(Math.ceil(projected / 10) * 10, p.budget);
          const question = tr(
            `That would cost ₹${projected}. Raise this order’s limit to ₹${max}?`,
            `Iska total ₹${projected} hoga. Is order ki limit ₹${max} kar dun?`,
          );
          state.budget = { id, qty, max, question, version: cart.version };
          say(question);
          emit("budget_required", { question });
          return;
        }
        const updated = await invoke("add_to_cart", {
          dish_id: id,
          quantity: qty,
          operation: "set",
          order_constraints: state.rules,
          expected_version: cart.version,
          request_id: randomUUID(),
        });
        if (inCart)
          say("Cart updated. The new total is ₹" + updated.total + ".");
        else await review(updated);
      };
      if (question) {
        const cart = await invoke("view_cart", {});
        const rules = combine(cart.order_constraints, state.rules ?? {});
        const result = await answerPicks(
          question,
          state.options ?? [],
          state.search,
          rules,
          invoke,
        );
        state.options = reply.items = result.items;
        reply.followUp = result.minimum ? "minimum" : question;
        emit("candidates", {
          items: reply.items,
          followUp: reply.followUp,
        });
        say(result.text);
      } else if (control?.action === "explore") {
        const cart = await invoke("view_cart", {});
        state.rules = combine(
          cart.order_constraints,
          state.rules ?? {},
          control.order_constraints,
        );
        const found = await invoke("search_restaurants", {
          order_constraints: state.rules,
          limit: 3,
        });
        state.options = reply.items = found.items;
        emit("candidates", { items: found.items });
        say(
          found.items.length
            ? "Here are the top matches in " +
                p.city +
                ". Prices are per serving."
            : "No dishes meet these limits in " +
                p.city +
                ". Try a different filter.",
        );
      } else if (control?.action === "cancel") {
        const order = await invoke("cancel_order", {
          order_id: control.order_id,
          request_id: randomUUID(),
        });
        emit("order_updated", { order });
        say(tr("Your order was cancelled.", "Aapka order cancel ho gaya."));
      } else if (control?.action === "reorder") {
        // Today's prices and today's rules decide; the usual preview and
        // approval still stand between this and a placed order.
        const cart = await invoke("view_cart", {});
        if (cart.version !== control.expected_version)
          throw new Problem("CART_CHANGED", "Refresh and try again.");
        if (cart.items.length)
          throw new Problem(
            "CART_NOT_EMPTY",
            "Your cart already has dishes. Review or remove them before ordering again.",
          );
        const past = await invoke("track_order", {
          order_id: control.order_id,
        });
        const lines = past.receipt.items;
        if (lines.length > 7)
          throw new Problem(
            "TOO_MANY_DISHES",
            "That order has too many dishes to repeat at once. Add them from the menu.",
          );
        let current = cart;
        const skipped: string[] = [];
        for (const line of lines)
          try {
            current = await invoke("add_to_cart", {
              operation: "add",
              dish_id: line.dish_id,
              quantity: line.quantity,
              expected_version: current.version,
              order_constraints: state.rules,
              request_id: randomUUID(),
            });
          } catch (e) {
            if (!(e instanceof Problem) || !blocks.has(e.code)) throw e;
            skipped.push(`Skipped ${line.name}. ${e.message}`);
          }
        if (current.items.length) state.rules = current.order_constraints;
        state.options = [];
        const number = past.order_id.slice(0, 8);
        const added = current.items.length;
        if (!added)
          say(
            [
              ...skipped,
              `Nothing from order #${number} can be ordered now. Your cart is unchanged.`,
            ].join(" "),
          );
        else {
          say(
            [
              `Added ${added === 1 ? "1 dish" : added + " dishes"} from order #${number} at today’s prices.`,
              ...skipped,
              "",
            ].join(" "),
          );
          await review(current);
        }
      } else if (control?.action === "relax") {
        const relax = { limit: control.limit, allergen: control.allergen };
        if (relax.limit === "allergen" && !relax.allergen)
          throw new Problem("INVALID_INPUT", "Choose the limit to remove.");
        const cart = await invoke("view_cart", {});
        if (cart.version !== control.expected_version)
          throw new Problem("CART_CHANGED", "Refresh and try again.");
        const before = combine(cart.order_constraints, state.rules ?? {});
        // Only this conversation's limits change. Saved preferences are
        // applied by the service on every search and order regardless.
        state.rules = without(before, relax);
        if (holds(cart.order_constraints, relax))
          await drop(owner, cart.version, relax);
        const last: Search = state.search ?? { tool: "search_restaurants" };
        const { tool, restaurant_id, ...text } = last;
        const found =
          tool === "get_menu" && restaurant_id
            ? await invoke("get_menu", {
                ...text,
                restaurant_id,
                order_constraints: state.rules,
                limit: 3,
              })
            : await invoke("search_restaurants", {
                ...text,
                order_constraints: state.rules,
                limit: 3,
              });
        state.options = reply.items = found.items;
        emit("candidates", { items: found.items });
        say(
          `Removed ${named(before, relax)}. Your saved preferences still apply. ` +
            (found.items.length
              ? "Here are the top matches with your other limits."
              : found.message),
        );
      } else if (control?.action === "cart") {
        const { operation, dish_id, quantity, expected_version } = control;
        const params = { operation, dish_id, quantity, expected_version };
        if (params.operation === "set") {
          const current = await invoke("view_cart", {});
          if (current.version !== params.expected_version || !params.quantity)
            throw new Problem("CART_CHANGED", "Refresh and try again.");
          await edit(current, params.dish_id, params.quantity, true);
        } else {
          const cart = await invoke("add_to_cart", {
            ...params,
            request_id: randomUUID(),
            order_constraints: state.rules,
          });
          if (cart.items.length) state.rules = cart.order_constraints;
          const line = cart.items.find((i) => i.dish_id === params.dish_id);
          if (!cart.items.length) state.options = [];
          say(
            line
              ? "Added " +
                  line.name +
                  " from " +
                  line.restaurant.name +
                  ". " +
                  line.eta_minutes +
                  " min estimated."
              : cart.items.length
                ? "Dish removed."
                : "Your cart is empty.",
          );
        }
      } else if (control?.action === "preview") {
        if (state.rules)
          await checkReview(owner, control.expected_version, state.rules);
        await present(
          await invoke("preview_order", {
            expected_version: control.expected_version,
          }),
        );
      } else if (kind === "decline") {
        say(
          tr(
            "I’ve stopped here. Your cart is unchanged.",
            "Theek hai, maine yahin rok diya. Aapka cart waisa hi hai.",
          ),
        );
      } else if (kind === "approve") {
        if (revision === undefined || !conversation_id)
          throw new Problem(
            "STALE_REPLY",
            "Refresh the conversation to confirm the latest amount.",
          );
        if (adjust) {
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
              await invoke("add_to_cart", {
                operation: "add",
                dish_id: adjust.dish_id,
                quantity: adjust.quantity,
                expected_version,
                request_id: randomUUID(),
                order_constraints: state.rules,
              }),
            );
        } else if (budget) {
          const expected_version = await loosen(owner, budget.version, {
            max_total: budget.max,
          });
          state.rules = { ...state.rules, max_total: budget.max };
          await review(
            await invoke("add_to_cart", {
              operation: "set",
              dish_id: budget.id,
              quantity: budget.qty,
              expected_version,
              request_id: randomUUID(),
              order_constraints: state.rules,
            }),
          );
        } else if (pending) {
          const id = open(pending.encrypted, owner);
          if (pending.preview.total > 2000 && pending.preview.stage === 1)
            await present(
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
            state.rules = {};
            state.options = [];
            delete state.search;
            const number = order.order_id.slice(0, 8);
            say(
              tr(
                `Order #${number} placed for ₹${order.total}.`,
                `Order #${number} ₹${order.total} mein place ho gaya.`,
              ),
            );
          }
        } else
          say(
            tr(
              "What would you like me to confirm? Review your cart first.",
              "Kya confirm karun? Pehle apna cart review karein.",
            ),
          );
      } else if (kind === "clarify")
        say(
          tr(
            "Would you prefer a light snack or a full meal?",
            "Halka snack chahiye ya poora khana?",
          ),
        );
      else if (kind === "cancel") {
        const { rows } = await db.query(
          "SELECT id FROM orders WHERE owner=$1 AND status NOT IN ('DELIVERED','CANCELLED') AND placed_at>now()-interval '100 seconds' LIMIT 2",
          [owner],
        );
        if (rows.length !== 1)
          say(
            "Which order should I cancel? Choose one in your tracking cards.",
          );
        else {
          const order = await invoke("cancel_order", {
            order_id: rows[0].id,
            request_id: randomUUID(),
          });
          emit("order_updated", { order });
          say(tr("Your order was cancelled.", "Aapka order cancel ho gaya."));
        }
      } else {
        const cart = await invoke("view_cart", {});
        const rules = combine(cart.order_constraints, state.rules ?? {});
        const selected = cart.items.length === 1 ? cart.items[0] : undefined;
        if (/\b(my usual|usual order)\b/i.test(message)) {
          const favorite = p.personalization
            ? await usual(owner, invoke, combine(rules, extract(message)))
            : undefined;
          if (!favorite)
            say(
              "I don’t have an eligible repeat order for you yet. What dish would you like?",
            );
          else {
            state.options = reply.items = [favorite];
            state.rules = combine(rules, extract(message));
            emit("candidates", { items: reply.items });
            say(
              "Your usual? " +
                favorite.name +
                " is available for ₹" +
                favorite.unit_price +
                ".",
            );
          }
        } else if (kind === "double") {
          if (selected) await edit(cart, selected.dish_id, 2);
          else
            say(
              tr(
                "Which dish should I make two of?",
                "Kaunsi dish do karni hai?",
              ),
            );
        } else if (kind === "milder") {
          if (!selected)
            say(
              tr(
                "Which dish should I make less spicy?",
                "Kaunsi dish kam spicy karni hai?",
              ),
            );
          else if (selected.spice_level === 0)
            say(
              tr(
                "That dish is already at the lowest spice level.",
                "Yeh dish pehle se sabse kam spicy hai.",
              ),
            );
          else {
            const milder = {
              ...rules,
              min_spice: 0,
              max_spice: selected.spice_level - 1,
            };
            const matches = await invoke("get_menu", {
              restaurant_id: selected.restaurant_id,
              quantity: selected.quantity,
              order_constraints: milder,
              limit: 3,
            });
            const replacement = matches.items[0];
            if (!replacement)
              say(
                tr(
                  "There’s no milder match at this restaurant. Your cart is unchanged.",
                  "Is restaurant mein isse kam spicy option nahi hai. Aapka cart waisa hi hai.",
                ),
              );
            else {
              const swapped = await invoke("add_to_cart", {
                operation: "swap",
                dish_id: replacement.dish_id,
                replace_dish_id: selected.dish_id,
                expected_version: cart.version,
                order_constraints: milder,
                request_id: randomUUID(),
              });
              state.rules = swapped.order_constraints;
              await review(swapped);
            }
          }
        } else {
          state.rules = combine(rules, extract(message));
          const result = await plan(
            {
              message,
              cart,
              profile: p,
              history: state.messages.slice(-6),
              options: state.options ?? [],
              tools,
              invoke,
              emit,
              say,
              rules: state.rules,
              signal: abort.signal,
              browse: kind === "browse",
            },
            model,
          );
          state.rules = result.rules;
          if (result.adjust) {
            state.adjust = result.adjust;
            emit("adjust_required", { question: result.adjust.question });
          }
          if (result.items) {
            reply.items = result.items;
            state.options = result.items;
            emit("candidates", { items: result.items });
          }
          if (result.cart) await review(result.cart);
        }
      }
    } catch (error) {
      const e =
        error instanceof Problem
          ? error
          : new Problem(
              "INTERRUPTED",
              "I couldn’t finish. Refresh to check the latest cart.",
            );
      emit("error", { code: e.code, message: e.message });
      say(e.message);
    } finally {
      clearTimeout(timeout);
      await Promise.race([
        client?.close().catch(() => undefined),
        sleep(2000, undefined, { ref: false }),
      ]);
      if (issued)
        await db.query(
          "DELETE FROM sessions WHERE owner=$1 AND kind='internal' AND digest=$2",
          [owner, digest(issued)],
        );
      state.messages = [
        ...state.messages,
        { role: "user" as const, text: message },
        reply,
      ].slice(-16);
      const saved = await db.query(
        "UPDATE conversations SET state=$1,busy_until=NULL WHERE owner=$2 AND revision=$3",
        [state, owner, session.revision],
      );
      if (saved.rowCount)
        emit("done", {
          revision: session.revision,
          conversation_id: session.id,
        });
      res.end();
    }
  });
}
