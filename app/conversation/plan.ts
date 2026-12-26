import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import Ajv from "ajv";
import { Problem } from "../problem.ts";
import { input, type Invoke, type Item, type Cart } from "../commerce/tools.ts";
import { combine } from "../commerce/policy.ts";
import type { Proposal } from "./adjust.ts";
import { planSearch } from "./search.ts";
import type { Emit } from "./state.ts";
import type { Limits, Profile } from "../validation.ts";

const allowed = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
] as const;
type PlanTool = (typeof allowed)[number];
export type Discovered = {
  name: string;
  inputSchema: Record<string, unknown>;
  description?: string;
};
type Context = {
  message: string;
  cart: Cart;
  profile: Profile;
  history: { text: string; role: string }[];
  options: Item[];
  tools: Discovered[];
  invoke: Invoke;
  emit: Emit;
  say: (text: string) => void;
  rules: Limits;
  signal: AbortSignal;
  browse: boolean;
};
type Outcome = {
  cart?: Cart;
  rules: Limits;
  items?: Item[];
  adjust?: Proposal;
};
function safe(i: Item) {
  return {
    dish_id: i.dish_id,
    name: i.name,
    quantity: i.quantity,
    price: i.unit_price,
    allergens: i.allergens,
    veg_type: i.veg_type,
    jain: i.jain_friendly,
    rating: i.rating,
    restaurant_id: i.restaurant_id,
    restaurant: i.restaurant.name,
    cuisine: i.restaurant.cuisine,
    eta_minutes: i.eta_minutes,
    spice: i.spice_level,
  };
}
export type StartModel = (signal: AbortSignal) => ReturnType<typeof startModel>;
function startModel(signal: AbortSignal) {
  return spawn("python", ["-X", "utf8", "app/provider.py"], {
    signal,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      GEMINI_MODEL: process.env.GEMINI_MODEL,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      PYTHONUTF8: "1",
    },
  });
}

export async function plan(
  ctx: Context,
  start: StartModel = startModel,
): Promise<Outcome> {
  const {
    profile,
    history,
    options,
    cart,
    tools,
    message,
    invoke,
    emit,
    say,
    signal,
  } = ctx;
  const model = process.env.GEMINI_MODEL;
  if (start === startModel && (!model || !process.env.GEMINI_API_KEY))
    throw new Problem(
      "MODEL_UNCONFIGURED",
      "Live chat needs a Gemini key and model. Use menu search to order.",
    );
  const schemas = tools.filter((t) => allowed.includes(t.name as PlanTool));
  const validate = new Ajv({ strict: false, validateFormats: false });
  const validators = new Map(
    schemas.map((t) => [t.name, validate.compile(t.inputSchema)]),
  );
  const context = {
    mode: ctx.browse ? "browse" : "order",
    message,
    history: history.map((h) => ({ role: h.role, text: h.text })),
    candidates: options.map(safe),
    cart: cart.items.map(safe),
    constraints: ctx.rules,
    profile: {
      city: profile.city,
      diet: profile.diet,
      allergens: profile.allergens,
      budget: profile.budget,
    },
  };
  const worker = start(signal);
  worker.on("error", () => worker.stdout.destroy());
  worker.stdin.on("error", () => worker.stdout.destroy());
  const send = (data: unknown) =>
    worker.stdin.write(JSON.stringify(data) + "\n");
  const seen = new Set<string>();
  let rules = ctx.rules,
    items = options,
    responded = false,
    searched = false,
    corrected = false;
  try {
    send({
      tools: schemas.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
      context,
    });
    for await (const line of createInterface({ input: worker.stdout })) {
      const event = JSON.parse(line);
      if (event.usage) {
        emit("usage", { model, usage: event.usage });
        continue;
      }
      if (event.error) {
        console.error("provider failure", event.error, event.detail ?? "");
        // A successful catalogue lookup is still usable if the provider fails
        // on its next round. Never reuse another turn's options or infer a write.
        if (searched && items.length && !responded && !signal.aborted) {
          say(
            "Genie couldn’t finish the reply. These menu matches meet your limits. Your cart is unchanged.",
          );
          return { items, rules };
        }
        throw new Problem(
          event.error,
          event.error === "RATE_LIMITED"
            ? "Gemini quota reached. Try later or use the menu."
            : "Gemini could not complete the request. Use the menu or try again.",
        );
      }
      if (event.delta) {
        if (
          !/\b(order (has been |is )?(placed|confirmed)|allergen.free|guaranteed safe|everyone else is closed)\b/i.test(
            event.delta,
          )
        ) {
          say(event.delta);
          responded = true;
        }
        continue;
      }
      if (event.done) {
        if (!responded)
          say(
            items.length
              ? "Here are matching dishes."
              : "Which dish would you like?",
          );
        return { items: searched ? items : undefined, rules };
      }
      const name = event.name as PlanTool;
      const key = JSON.stringify([name, event.args]);
      const check = validators.get(name);
      if (!check?.(event.args) || seen.has(key)) {
        // Paths and schema messages only: argument values can carry user text.
        const why = !check
          ? "unknown tool"
          : seen.has(key)
            ? "repeated call"
            : (check.errors ?? [])
                .map(
                  (e) =>
                    `${e.instancePath || "arguments"} ${e.message}` +
                    (e.params?.additionalProperty
                      ? ` (${e.params.additionalProperty})`
                      : ""),
                )
                .join("; ");
        console.error("rejected plan", name, why);
        // A tool outside the plan is never retried. One malformed or repeated
        // call gets the reason back instead of ending the turn; it never runs.
        if (!check || corrected)
          throw new Problem(
            "INVALID_PLAN",
            "Please try a more specific request.",
          );
        corrected = true;
        send({
          error: "INVALID_CALL",
          detail: `${why}. Fix the arguments or use the earlier result.`,
        });
        continue;
      }
      seen.add(key);
      if (name === "view_cart") {
        const current = await invoke(name, {});
        send({ items: current.items.map(safe), total: current.total });
        continue;
      }
      if (name === "search_restaurants" || name === "get_menu") {
        const search = await planSearch(ctx, name, event.args, rules);
        if (search.kind === "done")
          return {
            items: search.items,
            rules: search.rules,
            adjust: search.adjust,
          };
        items = search.items;
        rules = search.rules;
        searched = true;
        send({
          items: items.map(safe),
          location_source: search.location_source,
        });
        continue;
      }
      return await applyEdit(ctx, event.args, items, rules);
    }
    throw new Problem(
      "PROVIDER_ERROR",
      "Check the Python provider setup and try again.",
    );
  } finally {
    worker.kill();
  }
}

async function applyEdit(
  ctx: Context,
  raw: unknown,
  items: Item[],
  rules: Limits,
): Promise<Outcome> {
  const { cart, message, invoke, say } = ctx;
  const args = input.add_to_cart.parse(raw);
  const target = items.find((i) => i.dish_id === args.dish_id);
  const existing = cart.items.find((i) => i.dish_id === args.dish_id);
  if (
    ctx.browse ||
    !args.dish_id ||
    (!existing && !target) ||
    args.operation === "clear" ||
    (args.operation === "remove" && !/remove|delete|hata/i.test(message)) ||
    (args.operation === "swap" && !/swap|replace|change|badal/i.test(message))
  ) {
    say("Which dish would you like to add?");
    return { items, rules };
  }
  rules = combine(rules, args.order_constraints ?? {});
  const next = await invoke("add_to_cart", {
    ...args,
    quantity:
      args.quantity ??
      (args.operation === "add" ? target?.quantity : undefined),
    order_constraints: rules,
    expected_version: cart.version,
    request_id: randomUUID(),
  });
  const dish = next.items.find((i) => i.dish_id === args.dish_id);
  if (dish)
    say(
      dish.name +
        " from " +
        dish.restaurant.name +
        " · ₹" +
        dish.line_total +
        " · spice " +
        dish.spice_level +
        "/5 · " +
        dish.eta_minutes +
        " min. ",
    );
  return {
    cart: next,
    rules: next.order_constraints,
    items: dish ? [dish] : [],
  };
}
