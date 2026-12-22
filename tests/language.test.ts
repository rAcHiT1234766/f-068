import { test } from "node:test";
import assert from "node:assert/strict";
import { intent, extract, generic } from "../app/language.ts";
import { combine, effective, travel } from "../app/policy.ts";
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
