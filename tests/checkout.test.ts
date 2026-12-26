import { test } from "node:test";
import assert from "node:assert/strict";
import { db, fresh } from "./support/http.ts";

test("tightening limits after an add blocks review until explicitly cleared", async () => {
  const a = await fresh();
  const { version } = await a.data("cart/items", { dish_id: "D1804" });
  await a.turn("Under 300", {
    action: "explore",
    order_constraints: { max_total: 299 },
  });
  assert.equal((await a.data("cart")).budget, 299);
  assert(!(await a.call("/api/orders/preview", {})).ok);
  const review = await a.turn("Review", {
    action: "preview",
    expected_version: version,
  });
  assert.equal(review.error, "BUDGET_EXCEEDED");
  assert(!review.preview);
  await a.turn("Clear temporary limits", {
    action: "relax",
    limit: "all",
    expected_version: version,
  });
  const cart = await a.data("cart");
  assert.equal(cart.budget, 700);
  assert.equal(
    (await a.data("orders/preview", { expected_version: cart.version })).total,
    409,
  );
});

test("remote agent transcript, budget approval, explicit placement, stale and foreign reads", async () => {
  const a = await fresh(),
    b = await fresh();
  const empty = await a.turn("make it two");
  assert.match(empty.reply, /Which dish/);
  const first = await a.turn(
    "Order something spicy under ₹300 in 30 minutes, no peanuts, vegetarian",
  );
  assert.deepEqual(first.calls, [
    "view_cart",
    "search_restaurants",
    "add_to_cart",
    "preview_order",
  ]);
  assert.equal(first.preview.items[0].dish_id, "D2114");
  const previous = await a.data("conversation");
  const second = await a.turn("Make it two");
  assert.match(second.reply, /₹550/);
  assert.deepEqual((await a.data("conversation")).budgetChange, {
    dish_id: "D2114",
    quantity: 2,
    version: first.preview.version,
  });
  assert.equal((await a.data("cart")).total, 272);
  assert.equal(
    (
      await a.call("/api/chat", {
        message: "Yes",
        conversation_id: previous.id,
        revision: previous.revision,
      })
    ).status,
    409,
  );
  const third = await a.turn("Yes");
  assert.equal(third.preview.total, 544);
  assert.equal((await a.data("conversation")).budgetChange, undefined);
  assert.equal((await a.data("orders")).length, 0);
  const final = await a.turn("Yes");
  assert.deepEqual(final.calls, ["place_order"]);
  const orders = await a.data("orders");
  assert.equal(orders.length, 1);
  assert.equal(
    (await b.call("/api/orders/" + orders[0].order_id + "/events")).status,
    404,
  );
  assert.equal((await b.data("cart")).total, 0);
  assert.deepEqual((await a.turn("yes")).calls, []);
});

test("two high-value user turns and decline", async () => {
  const a = await fresh({ city: "Pune", budget: 3000, allergens: [] });
  await a.data("cart/items", { dish_id: "D0559", quantity: 21 });
  const control = { action: "preview", expected_version: 1 };
  assert.equal((await a.turn("Review", control)).preview.stage, 1);
  await a.turn("Abhi order mat karo");
  assert.deepEqual((await a.turn("haan")).calls, []);
  await a.turn("Review", control);
  assert.equal((await a.turn("haan")).preview.stage, 2);
  assert.equal((await a.data("orders")).length, 0);
  assert.deepEqual((await a.turn("Yes")).calls, ["place_order"]);
  assert.equal((await a.data("orders")).length, 1);
});

test("less spicy swap stays in one restaurant and refreshes preview", async () => {
  const a = await fresh();
  await a.data("cart/items", {
    dish_id: "D1815",
    order_constraints: { min_spice: 4 },
  });
  const result = await a.turn("Haan, par thoda kam spicy");
  assert.deepEqual(result.calls, [
    "view_cart",
    "get_menu",
    "add_to_cart",
    "preview_order",
  ]);
  assert.equal(result.preview.restaurant_id, "R073");
  assert(result.preview.items[0].spice_level < 4);
  assert.equal((await a.data("orders")).length, 0);
});

test("removing a limit chip drops only that temporary limit; saved preferences still apply", async () => {
  const a = await fresh();
  await a.turn("Spicy veg under ₹300", {
    action: "explore",
    order_constraints: {
      min_spice: 4,
      max_total: 299,
      diet: "veg",
      max_eta_minutes: 30,
    },
  });
  assert.deepEqual((await a.data("conversation")).rules, {
    diet: "veg",
    exclude_allergens: [],
    max_total: 299,
    max_eta_minutes: 30,
    min_spice: 4,
  });
  await a.turn("Add", {
    action: "cart",
    operation: "add",
    expected_version: 0,
    dish_id: "D2114",
    quantity: 1,
  });
  const cart = await a.data("cart");
  assert.equal(cart.budget, 299);
  const quote = await a.data("orders/preview", {
    expected_version: cart.version,
  });
  const relaxed = await a.turn("Remove “Up to ₹299”", {
    action: "relax",
    limit: "max_total",
    expected_version: cart.version,
  });
  assert.deepEqual(relaxed.calls, ["view_cart", "search_restaurants"]);
  assert.match(
    relaxed.reply,
    /^Removed the ₹299 order limit\. Your saved preferences still apply\./,
  );
  const { rules, messages } = await a.data("conversation");
  assert.equal(rules.max_total, undefined);
  assert.equal(rules.min_spice, 4);
  assert.equal(rules.max_eta_minutes, 30);
  const after = await a.data("cart");
  assert.equal(after.budget, 700);
  assert.equal(after.version, cart.version + 1);
  assert.equal(after.order_constraints.min_spice, 4);
  // A preview made under the old limit can no longer be confirmed.
  assert.notEqual(
    (
      await a.call("/api/orders", {
        confirmation_id: quote.confirmation_id,
      })
    ).status,
    200,
  );
  const shown = messages.at(-1).items;
  assert(shown.length);
  for (const i of shown) {
    assert(i.spice_level >= 4);
    assert.equal(i.veg_type, "veg");
    assert(!i.allergens.includes("peanut"));
  }
  // Removing a limit the profile also sets changes nothing: the profile decides.
  await a.turn("Remove “Vegetarian only”", {
    action: "relax",
    limit: "diet",
    expected_version: after.version,
  });
  await a.turn("Remove “No peanut”", {
    action: "relax",
    limit: "allergen",
    allergen: "peanut",
    expected_version: (await a.data("cart")).version,
  });
  const profileOnly = (await a.data("conversation")).messages.at(-1).items;
  assert(profileOnly.length);
  for (const i of profileOnly) {
    assert.equal(i.veg_type, "veg");
    assert(!i.allergens.includes("peanut"));
  }
  const stale = await a.turn("Remove “Spice 4 or more”", {
    action: "relax",
    limit: "spice",
    expected_version: 0,
  });
  assert.equal(stale.error, "CART_CHANGED");
  assert.equal((await a.data("conversation")).rules.min_spice, 4);
  assert.equal((await a.data("orders")).length, 0);
  // The last search's dish text is kept when a limit is removed.
  const b = await fresh();
  await b.turn("dish: Paneer, show under 600");
  assert.equal((await b.data("conversation")).rules.max_total, 599);
  await b.turn("Remove “Up to ₹599”", {
    action: "relax",
    limit: "max_total",
    expected_version: (await b.data("cart")).version,
  });
  const paneer = (await b.data("conversation")).messages.at(-1).items;
  assert(paneer.length);
  for (const i of paneer)
    assert.match(i.name + i.restaurant.name + i.restaurant.cuisine, /paneer/i);
});

test("order again re-checks today's price and rules, previews, and never places", async () => {
  const a = await fresh(),
    b = await fresh();
  await a.data("cart/items", { dish_id: "D2114", quantity: 2 });
  const quote = await a.data("orders/preview", {});
  const placed = await a.data("orders", {
    confirmation_id: quote.confirmation_id,
  });
  const reorder = async (who: typeof a) =>
    who.turn("Order again", {
      action: "reorder",
      order_id: placed.order_id,
      expected_version: (await who.data("cart")).version,
    });
  // Another account can't repeat someone else's order.
  assert.equal((await reorder(b)).error, "UNAVAILABLE");
  assert.equal((await b.data("cart")).total, 0);
  try {
    await db.query("UPDATE dishes SET price=281 WHERE id='D2114'");
    const again = await reorder(a);
    assert.deepEqual(again.calls, [
      "view_cart",
      "track_order",
      "add_to_cart",
      "preview_order",
    ]);
    assert.equal(again.preview.total, 562);
    assert.match(
      again.reply,
      /^Added 1 dish from order #\S+ at today’s prices/,
    );
  } finally {
    await db.query("UPDATE dishes SET price=272 WHERE id='D2114'");
  }
  assert.equal((await a.data("orders")).length, 1);
  // Dishes already in the cart are never replaced.
  assert.equal((await reorder(a)).error, "CART_NOT_EMPTY");
  assert.equal((await a.data("cart")).items[0].quantity, 2);
  // A dish that no longer fits the saved rules is skipped, with the reason.
  await a.data("cart/items", { operation: "clear" });
  await db.query(
    "UPDATE users SET profile=jsonb_set(profile,'{budget}','300') WHERE id=$1",
    [a.owner],
  );
  const blocked = await reorder(a);
  assert.deepEqual(blocked.calls, ["view_cart", "track_order", "add_to_cart"]);
  assert.match(blocked.reply, /^Skipped Mysore Masala Dosa.*₹544 exceeds/);
  assert.match(blocked.reply, /Your cart is unchanged\.$/);
  assert.equal(blocked.preview, undefined);
  assert.equal((await a.data("cart")).total, 0);
  assert.equal((await a.data("orders")).length, 1);
});

test("only one simultaneous approval can claim a conversation revision", async () => {
  const a = await fresh();
  const cart = await a.data("cart/items", { dish_id: "D2114" });
  await a.turn("Review", { action: "preview", expected_version: cart.version });
  const { id, revision } = await a.data("conversation");
  const approve = () =>
    a.call("/api/chat", { message: "Yes", conversation_id: id, revision });
  const replies = await Promise.all([approve(), approve()]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const conflict = await replies.find((r) => r.status === 409)!.json();
  assert.equal(conflict.code, "TURN_CONFLICT");
  const stream = await replies.find((r) => r.status === 200)!.text();
  assert.match(stream, /"type":"order_placed"/);
  assert.equal((await a.data("orders")).length, 1);
  const saved = await a.data("conversation");
  assert.equal(saved.revision, revision + 1);
  assert.equal(saved.preview, undefined);
});

test("an approval without a revision consumes the choice without placing the order", async () => {
  const a = await fresh();
  const cart = await a.data("cart/items", { dish_id: "D2114" });
  await a.turn("Review", { action: "preview", expected_version: cart.version });
  const { id, preview } = await a.data("conversation");
  assert.equal(preview.total, cart.total);
  assert(!("confirmation_id" in preview));
  const attempted = await a.call("/api/chat", {
    message: "yes",
    conversation_id: id,
  });
  assert.equal(attempted.status, 200);
  assert.match(await attempted.text(), /"code":"STALE_REPLY"/);
  assert.equal((await a.data("conversation")).preview, undefined);
  assert.deepEqual((await a.turn("yes")).calls, []);
  assert.equal((await a.data("orders")).length, 0);
  assert.equal((await a.data("cart")).total, cart.total);
});

test("a failed control takes priority over approval text and releases its internal session", async () => {
  const a = await fresh();
  const cart = await a.data("cart/items", { dish_id: "D2114" });
  await a.turn("Review", { action: "preview", expected_version: cart.version });
  const failed = await a.turn("yes", {
    action: "cart",
    operation: "remove",
    dish_id: "D2114",
    expected_version: cart.version - 1,
  });
  assert.equal(failed.error, "CART_CHANGED");
  assert.deepEqual(failed.calls, ["add_to_cart"]);
  const active = await db.query(
    "SELECT 1 FROM sessions WHERE owner=$1 AND kind='internal'",
    [a.owner],
  );
  assert.equal(active.rowCount, 0);
  assert.deepEqual((await a.turn("yes")).calls, []);
  assert.equal((await a.data("cart")).total, cart.total);
  assert.equal((await a.data("orders")).length, 0);
});

test("ambiguous cancellation waits for a selection and the last active order can be cancelled by text", async () => {
  const a = await fresh();
  async function place() {
    await a.data("cart/items", { dish_id: "D2114" });
    const { confirmation_id } = await a.data("orders/preview", {});
    return a.data("orders", { confirmation_id });
  }
  const first = await place(),
    second = await place();
  const unclear = await a.turn("cancel my order");
  assert.deepEqual(unclear.calls, []);
  assert.match(unclear.reply, /Which order/);
  const selection = await a.turn("Cancel", {
    action: "cancel",
    order_id: first.order_id,
  });
  assert.deepEqual(selection.calls, ["cancel_order"]);
  assert.equal((await a.data("orders/" + first.order_id)).status, "CANCELLED");
  assert.equal((await a.data("orders/" + second.order_id)).can_cancel, true);
  assert.deepEqual((await a.turn("cancel my order")).calls, ["cancel_order"]);
  assert.equal((await a.data("orders/" + second.order_id)).status, "CANCELLED");
});
