import { test } from "node:test";
import assert from "node:assert/strict";
import {
  intent,
  extract,
  generic,
  hinglish,
} from "../app/conversation/language.ts";
import { clockTime, named } from "../app/conversation/meals.ts";
import { meal, rank, suits } from "../shared/meals.ts";
import type { Item } from "../app/commerce/tools.ts";
import { combine, effective, travel } from "../app/commerce/policy.ts";
import { profile } from "../app/validation.ts";
test("an edit or negative cannot approve an order", () => {
  for (const text of [
    "Yes, but change it to two",
    "No, order it",
    "Abhi order mat karo",
    "Haan, par thoda kam spicy",
    "haan?",
    "Yes, but no onions",
  ])
    assert.notEqual(intent(text), "approve");
  assert.equal(intent("Haan!"), "approve");
  assert.equal(intent("Isko do kar do"), "double");
  assert.equal(intent("Make it two."), "double");
  assert.equal(intent("Show me vegetarian choices"), "browse");
});
test("inclusive and strict caps do not confuse prices with time", () => {
  assert.deepEqual(
    extract(
      "order something spicy under ₹300 within 30 minutes, no peanuts, vegetarian",
    ),
    {
      max_total: 299,
      max_eta_minutes: 30,
      min_spice: 4,
      diet: "veg",
      exclude_allergens: ["peanut"],
    },
  );
  assert.equal(extract("up to 300").max_total, 300);
  assert.deepEqual(
    extract("300 ke andar kuch teekha veg dikhao, moongfali nahi"),
    {
      diet: "veg",
      max_total: 300,
      min_spice: 4,
      exclude_allergens: ["peanut"],
    },
  );
  assert.throws(() => extract("no nuts"));
  assert.throws(() => extract("no onions"));
  assert.deepEqual(extract("without tree nuts"), {
    exclude_allergens: ["tree_nut"],
  });
});
test("saved policy dominates weaker requests and inputs are strict", () => {
  const p = profile.parse({
    city: "Delhi",
    diet: "veg",
    allergens: ["peanuts"],
  });
  const limits = effective(
    p,
    combine({ diet: "nonveg", max_total: 900 }, { exclude_allergens: ["egg"] }),
  );
  assert.deepEqual(limits, {
    diet: "veg",
    max_total: 500,
    exclude_allergens: ["egg", "peanut"],
  });
  for (const change of [
    { user_id: "x" },
    { lat: 2 },
    { lng: NaN, lat: 3 },
    { budget: -5 },
    { allergens: ["nuts"] },
  ])
    assert.throws(() => profile.parse({ ...p, ...change }));
  assert.equal(travel({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }), 334);
});
test("only meal and filler words make a query that names no dish", () => {
  for (const q of ["lunch", "light lunch", "Quick dinner!", "something tasty"])
    assert.ok(generic(q), q);
  assert.ok(generic("jain lunch", "jain"));
  assert.ok(generic("veg lunch", "jain"));
  assert.ok(!generic("jain lunch"), "a diet word is kept unless enforced");
  assert.ok(!generic("jain lunch", "veg"), "veg does not cover jain");
  for (const q of ["paneer biryani", "lunch thali", "dosa", "पनीर lunch", ""])
    assert.ok(!generic(q), q);
});
test("meal times use India time, and ranking only reorders", () => {
  const at = (utc: string) => new Date("2026-12-22T" + utc + ":00Z");
  assert.equal(meal(at("03:00")), "breakfast");
  assert.equal(meal(at("23:29")), "late night");
  assert.equal(meal(at("23:30")), "breakfast");
  assert.equal(meal(at("05:29")), "breakfast");
  assert.equal(meal(at("05:30")), "lunch");
  assert.equal(meal(at("10:00")), "snack");
  assert.equal(meal(at("13:30")), "dinner");
  assert.equal(meal(at("17:30")), "late night");
  assert.equal(clockTime(at("14:45")), "8:15 pm");
  assert.equal(clockTime(at("18:30")), "12:00 am");
  assert.equal(clockTime(at("06:30")), "12:00 pm");
  assert.equal(named("Kuch nashta bhejo"), "breakfast");
  assert.equal(named("light dinner please"), "dinner");
  assert.equal(named("something spicy"), undefined);
  const dish = (dish_id: string, name: string) => ({ dish_id, name }) as Item;
  const items = [
    dish("D1", "Masala Dosa"),
    dish("D2", "Kadai Paneer"),
    dish("D3", "Dal Makhani"),
  ];
  assert.deepEqual(
    rank(items, "dinner").map((i) => i.dish_id),
    ["D2", "D3", "D1"],
  );
  assert.deepEqual(
    rank(items, "breakfast").map((i) => i.dish_id),
    ["D1", "D2", "D3"],
  );
  assert.equal(rank(items, "snack").length, 3);
  // The catalogue's five desserts are never promoted as a meal, at any hour.
  const meals = [
    "breakfast",
    "lunch",
    "snack",
    "dinner",
    "late night",
  ] as const;
  for (const name of [
    "Rasmalai",
    "Fruit Custard",
    "Peanut Chikki",
    "Gulab Jamun",
    "Chocolate Brownie (Large)",
  ])
    for (const when of meals)
      assert(!suits(dish("D9", name), when), name + " at " + when);
});
test("Hinglish or Devanagari text gets Hinglish fixed replies", () => {
  for (const text of [
    "Isko do kar do",
    "Abhi order mat karo",
    "300 ke andar kuch teekha veg dikhao, moongfali nahi",
    "Haan, par thoda kam spicy",
    "इसे दो कर दो",
  ])
    assert.ok(hinglish(text), text);
  for (const text of ["Order something spicy under 300", "Yes", "make it two"])
    assert.ok(!hinglish(text), text);
});
