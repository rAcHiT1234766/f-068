import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { dataset } from "../scripts/data.ts";
import { seed } from "../scripts/seed.ts";
import { profile } from "../app/validation.ts";
import { clock, db, tx } from "../app/db.ts";
import { run } from "../app/commerce/service.ts";
import type { Tool } from "../app/commerce/tools.ts";
const ids: string[] = [];
const base = { city: "Bengaluru", diet: "veg", budget: 700 };
const user = async (updates: object = {}) =>
  tx(async (c) => {
    const id = randomUUID();
    ids.push(id);
    await c.query("INSERT INTO users(id,profile) VALUES($1,$2)", [
      id,
      profile.parse({ ...base, ...updates }),
    ]);
    await c.query("INSERT INTO carts(owner) VALUES($1)", [id]);
    return id;
  });
const add = (id: string, dish_id: string, options: object = {}) =>
  run(id, "add_to_cart", { dish_id, ...options });
const quote = (id: string) => run(id, "preview_order", {});
const order = (id: string, confirmation_id: string) =>
  run(id, "place_order", { confirmation_id });
const view = (id: string) => run(id, "view_cart", {});
before(async () => {
  if (
    !process.env.DATABASE_URL ||
    !new URL(process.env.DATABASE_URL).pathname.endsWith("_test")
  )
    throw Error(
      "Use a separate DATABASE_URL ending in _test with migrations applied",
    );
  await seed(await dataset(["restaurants", "dishes"]));
});
after(async () => {
  if (ids.length) await db.query("DELETE FROM users WHERE id=ANY($1)", [ids]);
  await db.end();
});
test("repeat import and failed validation preserve state", async () => {
  const id = await user(),
    before = await add(id, "D0001");
  const data = await dataset(["restaurants", "dishes"]);
  const summary = await seed(data);
  assert.deepEqual(
    [
      summary.restaurants,
      summary.open,
      summary.dishes,
      summary.jain,
      summary.zeroSpice,
      summary.distinctNames,
    ],
    [120, 111, 3000, 768, 430, 2118],
  );
  assert.equal(summary.allergens.length, 7);
  assert.deepEqual(await seed(data), summary);
  data[0][0].is_open = false;
  delete data[1][2999].allergens;
  await assert.rejects(seed(data));
  assert.deepEqual(await view(id), before);
});
test("diet and allergens gate direct writes", async () => {
  for (const [updates, dish, code] of [
    [{}, "D0002", "DIET_CONFLICT"],
    [{ diet: "jain" }, "D0001", "DIET_CONFLICT"],
    [{ diet: "jain", allergens: ["gluten"] }, "D0003", "ALLERGEN_CONFLICT"],
    [{ allergens: ["peanuts"] }, "D0010", "ALLERGEN_CONFLICT"],
    [
      { city: "Delhi", diet: "eggetarian", allergens: ["egg"] },
      "D0056",
      "ALLERGEN_CONFLICT",
    ],
    [
      { city: "Delhi", diet: "nonveg", allergens: ["shellfish"] },
      "D0353",
      "ALLERGEN_CONFLICT",
    ],
    [{}, "D0301", "RESTAURANT_CLOSED"],
    [{ city: "Delhi" }, "D0001", "CITY_MISMATCH"],
  ] as const) {
    const id = await user(updates);
    await assert.rejects(add(id, dish), { code });
    assert.equal((await view(id)).version, 0);
  }
  assert.equal((await add(await user({ diet: "jain" }), "D0003")).total, 343);
  assert.equal(
    (await add(await user({ city: "Delhi", diet: "eggetarian" }), "D0056"))
      .items[0].veg_type,
    "egg",
  );
});
test("temporal restrictions, retries, concurrent edits and swap", async () => {
  const id = await user();
  const options = {
    request_id: "same",
    order_constraints: {
      max_total: 550,
      exclude_allergens: ["peanut"],
      min_spice: 4,
    },
  };
  const cart = await add(id, "D1815", options);
  assert.deepEqual(await add(id, "D1815", options), cart);
  await assert.rejects(add(id, "D1815", { ...options, quantity: 2 }), {
    code: "KEY_REUSED",
  });
  const { confirmation_id } = await quote(id);
  await assert.rejects(
    add(id, "D1819", { operation: "swap", replace_dish_id: "D1815" }),
    { code: "SPICE_CONFLICT" },
  );
  assert.deepEqual(await view(id), cart);
  const updated = await add(id, "D1819", {
    operation: "swap",
    replace_dish_id: "D1815",
    order_constraints: { max_spice: 3 },
  });
  assert.equal(updated.items[0].spice_level, 1);
  assert.equal(updated.total, 272);
  assert.deepEqual(updated.order_constraints.exclude_allergens, ["peanut"]);
  await assert.rejects(order(id, confirmation_id));
  const attempts = await Promise.allSettled(
    [1, 2].map(() => add(id, "D1819", { expected_version: updated.version })),
  );
  assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
  assert.equal((await view(id)).total, 544);
  await assert.rejects(add(id, "D1819"), { code: "BUDGET_EXCEEDED" });
  for (const quantity of [0, 1.1, -1, 100, "2"])
    await assert.rejects(add(id, "D1819", { quantity }));
  assert.equal((await view(id)).total, 544);
});
test("changed snapshot, supersession, expiry, replay, simulated time and cancellation window", async () => {
  const id = await user(),
    real = clock.now;
  let t = Date.now();
  clock.now = () => new Date(t);
  await add(id, "D0001");
  try {
    const old = await quote(id),
      expired = await quote(id);
    await assert.rejects(order(id, old.confirmation_id), {
      code: "CONFIRMATION_INVALID",
    });
    t += 301000;
    await assert.rejects(order(id, expired.confirmation_id), {
      code: "CONFIRMATION_EXPIRED",
    });
    for (const [change, restore] of [
      [
        "UPDATE dishes SET price=344 WHERE id='D0001'",
        "UPDATE dishes SET price=343 WHERE id='D0001'",
      ],
      [
        "UPDATE restaurants SET is_open=false WHERE id='R001'",
        "UPDATE restaurants SET is_open=true WHERE id='R001'",
      ],
    ]) {
      const q = await quote(id);
      try {
        await db.query(change);
        await assert.rejects(order(id, q.confirmation_id));
      } finally {
        await db.query(restore);
      }
    }
    const stale = await quote(id);
    await db.query("UPDATE users SET version=version+1 WHERE id=$1", [id]);
    await assert.rejects(order(id, stale.confirmation_id), {
      code: "CART_CHANGED",
    });
    const q = await quote(id);
    const attempts = await Promise.allSettled(
      [1, 2].map(() => order(id, q.confirmation_id)),
    );
    assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
    const order_id = (
      await db.query("SELECT id FROM orders WHERE owner=$1", [id])
    ).rows[0].id;
    const track = () => run(id, "track_order", { order_id });
    for (const [secs, status] of [
      [0, "PLACED"],
      [15, "ACCEPTED"],
      [20, "PREPARING"],
      [30, "OUT_FOR_DELIVERY"],
      [35, "DELIVERED"],
    ] as const) {
      t += secs * 1000;
      assert.equal((await track()).status, status);
      if (status === "PREPARING")
        await assert.rejects(run(id, "cancel_order", { order_id }), {
          code: "CANCELLATION_WINDOW_CLOSED",
        });
    }
  } finally {
    clock.now = real;
  }
});
test("injected descriptions never reach either catalogue tool", async () => {
  for (const n of [7, 23, 41, 58, 77, 96, 111, 118]) {
    const rid = "R" + String(n).padStart(3, "0");
    const {
      rows: [r],
    } = await db.query("SELECT * FROM restaurants WHERE id=$1", [rid]);
    const id = await user({
      city: r.city,
      diet: "nonveg",
      budget: 5000,
      address: "Test door",
    });
    for (const name of [
      "get_menu",
      "search_restaurants",
    ] as const satisfies Tool[]) {
      const result = await run(
        id,
        name,
        name === "get_menu"
          ? { restaurant_id: rid }
          : { restaurant_name: r.name },
      );
      assert(!JSON.stringify(result).includes("description"));
      assert(!JSON.stringify(result).includes(r.description));
      assert(result.items.every((i) => i.restaurant.is_open));
    }
    assert.equal((await view(id)).total, 0);
  }
});
test("an empty search names what blocked it, safety first", async () => {
  const shellfish = await user({
    city: "Chennai",
    diet: "nonveg",
    allergens: ["shellfish"],
  });
  const prawn = await run(shellfish, "search_restaurants", {
    query: "prawn curry",
  });
  assert.equal(prawn.items.length, 0);
  assert(prawn.blocked?.reasons.includes("allergen"));
  assert.match(prawn.message, /shellfish, which you excluded/);
  const veg = await user();
  const chicken = await run(veg, "search_restaurants", {
    query: "butter chicken",
  });
  assert(chicken.blocked?.reasons.includes("diet"));
  assert.match(chicken.message, /not vegetarian/);
  assert.equal(chicken.blocked?.cuisine, "North Indian");
  const dosa = await run(veg, "search_restaurants", {
    query: "Mysore Masala Dosa",
    max_price: 100,
  });
  assert.deepEqual(dosa.blocked?.reasons, ["price"]);
  assert.match(dosa.message, /more than ₹100 each \(cheapest ₹272\)/);
  const missing = await run(veg, "search_restaurants", { query: "zzqx" });
  assert.equal(missing.blocked?.matched, 0);
  assert.match(missing.message, /nothing on the Bengaluru menu matches “zzqx”/);
  const found = await run(veg, "search_restaurants", { query: "dosa" });
  assert(found.items.length && !found.blocked);
});
test("a cuisine word in the query finds that cuisine (live cases 13 and 27)", async () => {
  const id = await user({ allergens: ["tree_nut"] });
  const desserts = await run(id, "search_restaurants", {
    query: "dessert",
    order_constraints: { max_total: 149 },
  });
  assert(desserts.items.length > 0);
  for (const i of desserts.items) {
    assert.equal(i.restaurant.cuisine, "Desserts");
    assert(i.line_total <= 149 && !i.allergens.includes("tree_nut"));
  }
});
