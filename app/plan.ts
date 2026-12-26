import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import Ajv from "ajv";
import { Problem } from "./db.ts";
import { input, type Item, type Cart } from "./tools.ts";
import { combine } from "./policy.ts";
import { generic } from "./language.ts";
import { propose, type Proposal } from "./adjust.ts";
import { clockTime, mealClock, named } from "./meals.ts";
import { meal, rank, suits } from "../shared/meals.ts";
import type { Invoke, Emit } from "./turns.ts";
import type { Limits, Profile } from "./validation.ts";

const allowed = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
] as const;
type PlanTool = (typeof allowed)[number];
// Limits a user may loosen, versus safety blocks that are never relaxed.
const relaxable: string[] = ["spice", "eta", "budget", "price", "rating"];
const unsafe = new Set(["allergen", "allergen_unknown", "diet"]);
type Discovered = {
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
        let a = input[name].parse(event.args);
        rules = combine(
          rules,
          a.order_constraints ?? {},
          {
            diet: a.diet,
            exclude_allergens: a.exclude_allergens,
            min_spice: a.min_spice,
            max_spice: a.max_spice,
            max_eta_minutes: a.max_eta_minutes,
          },
          { diet: a.jain_friendly ? "jain" : a.veg_only ? "veg" : undefined },
        );
        // An open-ended search fetches more eligible dishes so the meal time can order them.
        const open = (x: typeof a) =>
          name === "search_restaurants" &&
          !x.query &&
          !x.restaurant_name &&
          !x.cuisine;
        let result = await invoke(name, {
          ...a,
          limit: open(a) ? 25 : 3,
          order_constraints: rules,
        });
        // A meal word such as "lunch" names no dish. When the text matched
        // nothing, search again without it; every rule still applies.
        if (
          !result.items.length &&
          result.blocked?.matched === 0 &&
          a.query &&
          generic(a.query, rules.diet)
        ) {
          a = { ...a, query: undefined };
          result = await invoke(name, {
            ...a,
            limit: 25,
            order_constraints: rules,
          });
        }
        items = result.items;
        if (open(a) && items.length) {
          const asked = named(ctx.message),
            now = mealClock.now(),
            when = asked ?? meal(now);
          const ranked = rank(items, when);
          if (ranked[0].dish_id !== items[0].dish_id)
            say(
              asked
                ? `${when[0].toUpperCase() + when.slice(1)} dishes come first. `
                : `It’s ${clockTime(now)} in ${ctx.profile.city}, so ${when} dishes come first. `,
            );
          // Live, the model sometimes skipped the ranked first dish, so an order turn
          // chooses only among dishes that suit the meal when any do.
          const fitting = ranked.filter((i) => suits(i, when));
          items = (ctx.browse || !fitting.length ? ranked : fitting).slice(
            0,
            3,
          );
        }
        searched = true;
        if (!items.length) {
          const reasons = result.blocked?.reasons ?? [];
          if (reasons.some((r) => relaxable.includes(r))) {
            // Show one verified dish and the exact change it needs; apply nothing yet.
            const adjust = await propose(invoke, name, a, rules, reasons, {
              budget: ctx.profile.budget,
              browse: ctx.browse,
              version: ctx.cart.version,
            });
            if (adjust) {
              say(result.message + " " + adjust.question);
              return { items, rules, adjust };
            }
            if (!reasons.some((r) => unsafe.has(r))) {
              say(
                result.message +
                  " Would you like to change one of these limits?",
              );
              return { items, rules };
            }
          }
          // A request for ideas can include other dishes under the same filters.
          // Never broaden a request to order a specific dish.
          if (ctx.browse && a.query && result.blocked?.matched === 0) {
            const alternatives = await invoke(name, {
              ...a,
              query: undefined,
              cursor: 0,
              limit: 3,
              order_constraints: rules,
            });
            if (alternatives.items.length) {
              say(
                result.message +
                  " These are different dishes within your limits. Your cart is unchanged.",
              );
              return { items: alternatives.items, rules };
            }
          }
          // Safety blocks are never relaxed; offer verified safe dishes instead.
          const text = Boolean(a.query || a.restaurant_name);
          const tries = new Set<string | undefined>();
          if (
            name === "search_restaurants" &&
            reasons.some((r) => unsafe.has(r))
          ) {
            if (text)
              tries.add(a.cuisine ?? result.blocked?.cuisine ?? undefined);
            if (text || a.cuisine) tries.add(undefined);
          }
          for (const cuisine of tries) {
            const offers = (
              await invoke("search_restaurants", {
                ...a,
                query: undefined,
                restaurant_name: undefined,
                cuisine,
                limit: 3,
                order_constraints: rules,
              })
            ).items;
            if (!offers.length) continue;
            say(
              result.message +
                " These meet your restrictions instead: " +
                offers
                  .map(
                    (i) =>
                      `${i.name} at ${i.restaurant.name} (₹${i.line_total}, ${i.eta_minutes} min)`,
                  )
                  .join("; ") +
                ". Would you like one of them?",
            );
            return { items: offers, rules };
          }
          say(result.message + " Would you like to try a different dish?");
          return { items, rules };
        }
        send({
          items: items.map(safe),
          location_source: result.location_source,
        });
        continue;
      }
      const a = input.add_to_cart.parse(event.args);
      const target = items.find((i) => i.dish_id === a.dish_id);
      const existing = cart.items.find((i) => i.dish_id === a.dish_id);
      if (
        ctx.browse ||
        !a.dish_id ||
        (!existing && !target) ||
        a.operation === "clear" ||
        (a.operation === "remove" && !/remove|delete|hata/i.test(message)) ||
        (a.operation === "swap" && !/swap|replace|change|badal/i.test(message))
      ) {
        say("Which dish would you like to add?");
        return { items, rules };
      }
      rules = combine(rules, a.order_constraints ?? {});
      const next = await invoke(name, {
        ...a,
        quantity:
          a.quantity ?? (a.operation === "add" ? target?.quantity : undefined),
        order_constraints: rules,
        expected_version: cart.version,
        request_id: randomUUID(),
      });
      const dish = next.items.find((i) => i.dish_id === a.dish_id);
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
    throw new Problem(
      "PROVIDER_ERROR",
      "Check the Python provider setup and try again.",
    );
  } finally {
    worker.kill();
  }
}
