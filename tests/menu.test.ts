import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../shared/contracts.ts";
import { blank, matchingDishes } from "../web/src/features/menu/filters.ts";
import { rankMenu } from "../web/src/features/menu/ranking.ts";

function dish(id: string, name: string, price: number, eta: number): Item {
  return {
    restaurant: {
      id: "R001",
      name: "Garden Kitchen",
      city: "Bengaluru",
      cuisine: "Indian",
      rating: 4.5,
      open_hours: "07:00-22:00",
      is_open: true,
      price_band: 2,
    },
    restaurant_id: "R001",
    dish_id: id,
    name,
    quantity: 1,
    unit_price: price,
    line_total: price,
    eta_minutes: eta,
    prep_minutes: 10,
    veg_type: "veg",
    jain_friendly: false,
    spice_level: 3,
    allergens: [],
    rating: 4,
  };
}
const dosa = dish("D0001", "Masala Dosa (Regular)", 299, 21);
const large = dish("D0002", "Masala Dosa (Large)", 300, 20);
const rice = dish("D0003", "Lemon Rice", 175, 15);
const menu: Parameters<typeof rankMenu>[0] = {
  items: [dosa, large, rice],
  filters: blank,
  query: "",
  home: true,
  period: "breakfast",
  sort: "recommended",
  section: "ideas",
  budget: 700,
  personalization: false,
  orders: [],
};

test("menu filters and the typed query must match the same dish", () => {
  const limits = { ...blank, price: "299", eta: "20" };
  assert.deepEqual(matchingDishes(menu.items, limits, "dosa"), []);
  assert.deepEqual(matchingDishes(menu.items, limits, " GARDEN "), [rice]);
});

test("Discover groups portion sizes while the full menu retains each choice", () => {
  assert.deepEqual(rankMenu(menu).results, [dosa, rice]);
  assert.deepEqual(rankMenu({ ...menu, home: false, sort: "price" }).results, [
    rice,
    dosa,
    large,
  ]);
  assert.deepEqual(menu.items, [dosa, large, rice]);
});

test("price and delivery collections apply the advertised boundaries before grouping", () => {
  assert.deepEqual(rankMenu({ ...menu, section: "deal" }).results, [
    dosa,
    rice,
  ]);
  assert.deepEqual(rankMenu({ ...menu, section: "quick" }).results, [
    rice,
    large,
  ]);
});
