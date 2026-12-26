import { type DB, tx } from "../db.ts";
import { digest } from "../credentials.ts";
import { Problem } from "../problem.ts";
import { combine } from "./policy.ts";
import { search } from "./catalog.ts";
import { input, output, type Tool, type Args, type Result } from "./tools.ts";
import { type Basket, edit, load, price } from "./cart.ts";
import { preview, place } from "./checkout.ts";
import { status } from "./orders.ts";

// Web search, repeat suggestions and direct cart edits share the current
// conversation's restrictions, including before the first cart write.
async function browserRules(c: DB, basket: Basket) {
  const {
    rows: [row],
  } = await c.query(
    "SELECT state->'rules' AS rules FROM conversations WHERE owner=$1",
    [basket.owner],
  );
  return combine(basket.rules, row?.rules ?? {});
}

export async function discover(owner: string) {
  return tx(async (c) => {
    const basket = await load(c, owner);
    const rules = await browserRules(c, basket);
    // Same bounded city catalogue as search. Filter before serialising so
    // client-side sorting, paging and order history never suggest blocked items.
    const { items, message } = await search(c, basket.profile, {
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
    const basket = await load(c, owner);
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
        await browserRules(c, basket),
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
      basket.rules = await browserRules(c, basket);
    switch (name) {
      case "search_restaurants":
      case "get_menu":
        data = await search(
          c,
          basket.profile,
          args as Args<"search_restaurants">,
        );
        break;
      case "view_cart":
        data = await price(c, basket, false);
        break;
      case "add_to_cart":
        data = await edit(c, basket, args as Args<"add_to_cart">);
        break;
      case "preview_order":
        data = await preview(c, basket, args as Args<"preview_order">);
        break;
      case "place_order":
        data = await place(c, basket, args as Args<"place_order">);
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
