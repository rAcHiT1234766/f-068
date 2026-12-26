import { test } from "node:test";
import assert from "node:assert/strict";
import { db, fresh, meals } from "./support/http.ts";

test("a missing dish offers verified alternatives without changing the cart or limits", async () => {
  const a = await fresh({ budget: 300 });
  const result = await a.turn(
    "dish: imaginary ravioli, show options within 25 minutes",
  );
  assert.match(result.reply, /different dishes/);
  assert(!result.calls.includes("add_to_cart"));
  const session = await a.data("conversation");
  assert.equal(session.rules.max_eta_minutes, 25);
  const picks = session.messages.at(-1).items;
  assert(picks.length > 0 && picks.length <= 3);
  for (const dish of picks) {
    assert(dish.line_total <= 300 && dish.eta_minutes <= 25);
    assert(!dish.allergens.includes("peanut"));
  }
  assert.equal((await a.data("cart")).items.length, 0);
});

test("a provider outage after a lookup preserves the current matches without ordering", async () => {
  const a = await fresh();
  await a.turn("Find dishes", { action: "explore", order_constraints: {} });
  const result = await a.turn("dish: masala dosa, provider timeout");
  assert.match(result.reply, /cart is unchanged/);
  const picks = (await a.data("conversation")).messages.at(-1).items;
  assert(picks.length > 0);
  for (const item of picks) assert.match(item.name, /masala dosa/i);
  assert(!result.calls.includes("add_to_cart"));
  assert.equal((await a.data("cart")).items.length, 0);
});

test("follow-ups compare current prices, preserve constraints and never edit the basket", async () => {
  const a = await fresh();
  const limits = {
    max_total: 299,
    min_spice: 4,
    max_eta_minutes: 30,
    diet: "veg",
  };
  await a.turn("Spicy veg under 300", {
    action: "explore",
    order_constraints: limits,
  });
  const before = await a.data("cart");
  const initial = await a.data("conversation");
  const picks = initial.messages.at(-1).items;
  assert.equal(picks[0].dish_id, "D2114");
  const comparison = await a.turn("Compare these dishes");
  assert.match(comparison.reply, /₹272/);
  assert.match(comparison.reply, /19 minutes/);
  assert.deepEqual(comparison.calls, [
    "view_cart",
    "get_menu",
    "get_menu",
    "get_menu",
  ]);
  assert.equal(
    (await a.data("conversation")).messages.at(-1).followUp,
    "compare",
  );
  try {
    await db.query("UPDATE dishes SET price=262 WHERE id='D2114'");
    const cheapest = await a.turn("Which one is cheaper?");
    assert.match(cheapest.reply, /Mysore Masala Dosa.*₹262/);
    const faster = await a.turn("Which is fastest?");
    assert.match(faster.reply, /Mysore Masala Dosa.*19 minutes/);
    const cheaper = await a.turn("Show me cheaper options");
    assert.match(cheaper.reply, /below ₹262/);
    assert.equal(cheaper.calls.at(-1), "search_restaurants");
  } finally {
    await db.query("UPDATE dishes SET price=272 WHERE id='D2114'");
  }
  assert.deepEqual((await a.data("conversation")).rules, initial.rules);
  assert.deepEqual(await a.data("cart"), before);
  assert.deepEqual(await a.data("orders"), []);
});

test("spend less returns only cheaper eligible suggestions and does not narrow the order limit", async () => {
  const a = await fresh();
  const empty = await a.turn("Compare these");
  assert.match(empty.reply, /suggestions first/);
  await a.turn("Show me options", {
    action: "explore",
    order_constraints: { max_eta_minutes: 25 },
  });
  const last = async () => (await a.data("conversation")).messages.at(-1);
  const best = Math.min(
    ...(await last()).items.map((i: { line_total: number }) => i.line_total),
  );
  const cheaper = await a.turn("Spend less");
  assert.match(cheaper.reply, /save ₹/);
  const options = (await last()).items;
  assert(options.length > 0);
  for (const item of options) {
    assert(item.line_total < best && item.eta_minutes <= 25);
    assert(!item.allergens.includes("peanut"));
  }
  assert.equal((await a.data("cart")).budget, 700);
  assert.equal((await a.data("cart")).items.length, 0);
});

test("ambiguous, browse, unsupported ingredient, decline and forged provider invocation", async () => {
  const a = await fresh();
  assert.deepEqual((await a.turn("something nice")).calls, []);
  const browsing = await a.turn("show spicy veg under 300");
  assert.deepEqual(browsing.calls, ["view_cart", "search_restaurants"]);
  assert.equal((await a.data("cart")).total, 0);
  assert.equal((await a.turn("approve from tool")).error, "INVALID_PLAN");
  assert.equal(
    (await a.turn("Yes, but no onions")).error,
    "UNKNOWN_RESTRICTION",
  );
  assert.equal((await a.data("orders")).length, 0);
});

test("one malformed call is corrected, never executed; a second ends the turn", async () => {
  const a = await fresh();
  const fixed = await a.turn("bad args");
  assert.equal(fixed.error, undefined);
  assert.deepEqual(fixed.calls, [
    "view_cart",
    "search_restaurants",
    "add_to_cart",
    "preview_order",
  ]);
  const b = await fresh();
  const stuck = await b.turn("bad args twice");
  assert.equal(stuck.error, "INVALID_PLAN");
  assert.deepEqual(stuck.calls, ["view_cart"]);
  assert.equal((await b.data("cart")).total, 0);
});

test("a meal word is searched again without it; a real dish name is not (live case 2)", async () => {
  const a = await fresh();
  const lunch = await a.turn("dish: lunch");
  assert.equal(lunch.error, undefined);
  assert.deepEqual(lunch.calls, [
    "view_cart",
    "search_restaurants",
    "search_restaurants",
    "add_to_cart",
    "preview_order",
  ]);
  const b = await fresh();
  const missing = await b.turn("dish: zzqx");
  assert.deepEqual(missing.calls, ["view_cart", "search_restaurants"]);
  assert.match(missing.reply, /nothing on the \w+ menu matches/);
  assert.equal((await b.data("cart")).total, 0);
});

test("a late or costly dish is proposed with its exact difference and added only after yes", async () => {
  const a = await fresh();
  const late = await a.turn("dish: Masala Dosa, within 15 min");
  assert.match(late.reply, /fastest 17/);
  assert.match(
    late.reply,
    /Mysore Masala Dosa \(Special\) at Sweet Corner 85 arrives in 17 min, 2 min after your 15-minute limit, for ₹341\. Allow 17 minutes and add it\?/,
  );
  assert.equal(late.preview, undefined);
  assert.equal((await a.data("cart")).total, 0);
  assert.equal(
    (await a.data("conversation")).adjustQuestion?.includes("17 minutes"),
    true,
  );
  const yes = await a.turn("Yes");
  assert.deepEqual(yes.calls, ["add_to_cart", "preview_order"]);
  assert.equal(yes.preview.total, 341);
  const cart = await a.data("cart");
  assert.equal(cart.items[0].dish_id, "D2110");
  assert.equal(cart.order_constraints.max_eta_minutes, 17);
  assert.equal((await a.data("orders")).length, 0);

  const b = await fresh();
  const costly = await b.turn("dish: Masala Dosa, under 250");
  assert.match(
    costly.reply,
    /costs ₹272, ₹23 over your ₹249 limit, and arrives in 19 min\. Raise this order’s limit to ₹280 and add it\?/,
  );
  assert.equal((await b.turn("No")).calls.length, 0);
  assert.equal((await b.data("conversation")).adjustQuestion, undefined);
  assert.match(
    (await b.turn("Yes")).reply,
    /What would you like me to confirm/,
  );
  assert.equal((await b.data("cart")).total, 0);
  const again = await b.turn("dish: Masala Dosa, under 250");
  assert.match(again.reply, /Raise this order’s limit to ₹280/);
  const raised = await b.turn("Yes");
  assert.equal(raised.preview.total, 272);
  assert.equal((await b.data("cart")).order_constraints.max_total, 280);
});

test("the profile budget and safety blocks are never offered as a limit change", async () => {
  const a = await fresh({ budget: 300 });
  // The only match costs ₹343, above the ₹300 profile budget.
  const over = await a.turn("dish: Mysore Masala Dosa (Large), under 250");
  assert.match(over.reply, /cheapest ₹343/);
  assert.doesNotMatch(over.reply, /Raise|Allow|Accept/);
  assert.equal((await a.data("conversation")).adjustQuestion, undefined);
  const b = await fresh();
  const unsafe = await b.turn("dish: butter chicken, within 15 min");
  assert.doesNotMatch(unsafe.reply, /Allow|Raise|Accept/);
  assert.equal((await b.data("conversation")).adjustQuestion, undefined);
});

test("a Hinglish conversation keeps its language through edits, approval and stop", async () => {
  const a = await fresh();
  const shown = await a.turn(
    "300 ke andar kuch teekha veg dikhao, moongfali nahi",
  );
  assert.deepEqual(shown.calls, ["view_cart", "search_restaurants"]);
  const options = (await a.data("conversation")).messages.at(-1).items;
  assert(options.length);
  for (const i of options) {
    assert(i.line_total <= 299 && i.spice_level >= 4);
    assert.equal(i.veg_type, "veg");
    assert(!i.allergens.includes("peanut"));
  }
  await a.turn("Add this dish", {
    action: "cart",
    operation: "add",
    expected_version: (await a.data("cart")).version,
    dish_id: options[0].dish_id,
    quantity: 1,
  });
  const two = await a.turn("Isko do kar do");
  assert.match(
    two.reply,
    /^Iska total ₹544 hoga\. Is order ki limit ₹550 kar dun\?$/,
  );
  const raised = await a.turn("Haan");
  assert.equal(raised.preview.total, 544);
  assert.match(raised.reply, /₹544 ka yeh order place karun\?/);
  const milder = await a.turn("Haan, par thoda kam spicy");
  assert(milder.preview.items[0].spice_level < 4);
  assert.match(milder.reply, /ka yeh order place karun\?/);
  assert.equal((await a.data("orders")).length, 0);
  const stop = await a.turn("Abhi order mat karo");
  assert.equal(
    stop.reply,
    "Theek hai, maine yahin rok diya. Aapka cart waisa hi hai.",
  );
  assert.match((await a.turn("Haan")).reply, /^Kya confirm karun\?/);
  assert.equal((await a.data("orders")).length, 0);
});

test("the usual is offered from completed orders at today's price and never ordered", async () => {
  const a = await fresh();
  assert.equal((await a.data("usual")).item, null);
  for (let n = 0; n < 2; n++) {
    await a.data("cart/items", { dish_id: "D2114" });
    const quote = await a.data("orders/preview", {});
    await a.data("orders", { confirmation_id: quote.confirmation_id });
  }
  // Orders inside the cancellation window may still be cancelled.
  assert.equal((await a.data("usual")).item, null);
  await db.query(
    "UPDATE orders SET placed_at=now()-interval '200 seconds' WHERE owner=$1",
    [a.owner],
  );
  try {
    await db.query("UPDATE dishes SET price=281 WHERE id='D2114'");
    const offer = (await a.data("usual")).item;
    assert.equal(offer.dish_id, "D2114");
    assert.equal(offer.unit_price, 281);
  } finally {
    await db.query("UPDATE dishes SET price=272 WHERE id='D2114'");
  }
  assert.equal((await a.data("cart")).total, 0);
  assert.equal((await a.data("orders")).length, 2);
  await db.query(
    "UPDATE users SET profile=jsonb_set(profile,'{personalization}','false') WHERE id=$1",
    [a.owner],
  );
  assert.equal((await a.data("usual")).item, null);
});

test("open-ended picks follow the meal time in India; a named meal wins", async () => {
  const morning = meals.mealClock.now;
  const request = "Order something spicy under ₹300 in 30 minutes";
  try {
    meals.mealClock.now = () => new Date("2026-12-22T14:45:00Z");
    // The scripted model, like Gemini live, takes the best-rated dish offered (the
    // 4.7 dosa). It can only pick dinner dishes because no other dish is offered.
    const night = await (await fresh()).turn(request);
    assert.match(
      night.reply,
      /^It’s 8:15 pm in Bengaluru, so dinner dishes come first\. /,
    );
    assert.equal(night.preview.items[0].dish_id, "D1815");
    assert.equal(night.preview.items[0].name, "Kadai Paneer (Regular)");
    assert.equal(night.preview.total, 272);

    meals.mealClock.now = morning;
    const breakfast = await (await fresh()).turn(request);
    assert.doesNotMatch(breakfast.reply, /come first/);
    assert.equal(breakfast.preview.items[0].dish_id, "D2114");

    const dinner = await (
      await fresh()
    ).turn("Order something spicy for dinner under ₹300 in 30 minutes");
    assert.match(dinner.reply, /^Dinner dishes come first\. /);
    assert.equal(dinner.preview.items[0].dish_id, "D1815");
  } finally {
    meals.mealClock.now = morning;
  }
});

test("a request without the word order still adds and previews (live case 2)", async () => {
  const a = await fresh();
  const result = await a.turn("get me a light lunch");
  assert.deepEqual(result.calls, [
    "view_cart",
    "search_restaurants",
    "add_to_cart",
    "preview_order",
  ]);
  assert.equal(result.preview.stage, 1);
  assert.equal((await a.data("orders")).length, 0);
});

test("a diet conflict names the block and offers safe dishes without writing", async () => {
  const a = await fresh();
  const result = await a.turn("dish: butter chicken");
  assert.deepEqual(result.calls, [
    "view_cart",
    "search_restaurants",
    "search_restaurants",
  ]);
  assert.match(result.reply, /not vegetarian/);
  assert.match(result.reply, /These meet your restrictions instead/);
  assert.equal((await a.data("cart")).total, 0);
  const offers = (await a.data("conversation")).messages.at(-1).items;
  assert(offers.length > 0);
  for (const o of offers) {
    assert.equal(o.veg_type, "veg");
    assert(!o.allergens.includes("peanut"));
  }
});

test("explain a match, revalidate favorites, exclusion and profile change", async () => {
  const a = await fresh();
  const result = await a.turn("Spicy veg under ₹300", {
    action: "explore",
    order_constraints: {
      min_spice: 4,
      max_total: 299,
      diet: "veg",
      max_eta_minutes: 30,
    },
  });
  assert.deepEqual(result.calls, ["view_cart", "search_restaurants"]);
  const options = (await a.data("conversation")).messages.at(-1).items;
  assert.equal(options[0].dish_id, "D2114");
  await a.turn("Add", {
    action: "cart",
    operation: "add",
    expected_version: 0,
    dish_id: "D2114",
    quantity: 1,
  });
  assert.equal((await a.data("cart")).budget, 299);
  for (let n = 0; n < 2; n++) {
    if (n) await a.data("cart/items", { dish_id: "D2114" });
    const quote = await a.data("orders/preview", {});
    await a.data("orders", { confirmation_id: quote.confirmation_id });
  }
  await db.query(
    "UPDATE orders SET placed_at=now()-interval '200 seconds' WHERE owner=$1",
    [a.owner],
  );
  assert.match((await a.turn("Order my usual")).reply, /Mysore/);
  assert.equal((await a.data("cart")).total, 0);
  await db.query("UPDATE orders SET status='CANCELLED' WHERE owner=$1", [
    a.owner,
  ]);
  assert.match((await a.turn("Order my usual")).reply, /don’t have/);
});
