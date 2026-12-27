import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { openQuickPicks } from "./quickPicks.ts";

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const headers = { "X-Twiggy": "1" };

// Use one account per project to stay within the sign-up rate limit.
const account = { email: "", password: "" };
test.beforeAll(async ({ playwright }, info) => {
  account.email = randomUUID() + "@example.com";
  account.password = randomUUID();
  const api = await playwright.request.newContext({
    baseURL: info.project.use.baseURL,
  });
  const r = await api.post("/api/auth/signup", {
    headers,
    data: {
      ...account,
      profile: {
        city: "Bengaluru",
        diet: "veg",
        budget: 500,
        allergens: ["peanut"],
        address: "",
        lat: null,
        lng: null,
        personalization: true,
      },
    },
  });
  expect(r.ok(), await r.text()).toBeTruthy();
  await api.dispose();
});

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Search menu" })).toBeVisible();
}
const theme = (page: Page) =>
  page.evaluate(() => document.documentElement.dataset.theme);

test("Discover and Full menu keep the food rules and navigation accessible", async ({
  page,
}) => {
  await signIn(page);
  const nav = page.getByRole("navigation", { name: "Menu and account" });
  const discover = nav.getByRole("button", { name: "Discover" });
  const menu = nav.getByRole("button", { name: "Full menu" });
  await expect(discover).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("No peanut", { exact: true })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeInViewport();
  const collection = page.getByRole("combobox", { name: "Browse dishes" });
  const deals = page.getByRole("button", { name: "Under ₹300", exact: true });
  await expect(collection.or(deals)).toBeVisible();
  if (await collection.isVisible()) {
    await collection.selectOption({ label: "Under ₹300" });
  } else {
    await deals.click();
    await expect(deals).toHaveAttribute("aria-pressed", "true");
  }
  await expect(page.locator(".dish").first()).toBeVisible();
  const prices = await page.locator(".dish .price").allTextContents();
  expect(
    prices.every((p) => Number(p.replace(/[^0-9]/g, "")) < 300),
  ).toBeTruthy();
  await menu.click();
  await expect(menu).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("searchbox")).toBeInViewport();
  await expect(page.getByRole("heading", { name: "All dishes" })).toBeVisible();
  await expect(page.getByLabel("Sort by")).toBeVisible();
  await discover.click();
  await expect(discover).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("No peanut", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Sort by")).toHaveCount(0);
});

test("search and Genie keep separate drafts while quick picks adapt to the available space", async ({
  page,
}) => {
  await page.route("**/ready", (route) =>
    route.fulfill({ json: { ready: true, model: "test" } }),
  );
  await signIn(page);
  const message = page.getByLabel("Message Genie");
  await message.fill("Something mild");
  const picks = page.getByRole("button", { name: "Quick picks" });
  const spicy = page.getByRole("button", { name: /^Spicy veg under/ });
  const compact = page.viewportSize()!.width < 640;
  await expect(picks).toBeVisible({ visible: compact });
  await expect(spicy).toBeVisible({ visible: !compact });
  await openQuickPicks(page);
  await expect(spicy).toBeVisible();
  await page.getByRole("button", { name: "Search menu" }).click();
  await expect(spicy).toBeVisible({ visible: !compact });
  const search = page.getByRole("searchbox", { name: "Search menu" });
  await expect(search).toBeFocused();
  await search.fill("paneer");
  await page.getByRole("button", { name: "Ask Genie" }).click();
  await expect(message).toBeFocused();
  await expect(message).toHaveValue("Something mild");
  await page.getByRole("button", { name: "Search menu" }).click();
  await expect(search).toHaveValue("paneer");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.locator("#results-title")).toBeFocused();
  await expect(page.locator(".dish").first()).toContainText(/paneer/i);
});

test("opening a dish explanation leaves the other cards at their own height", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  const dishes = page.locator(".dish:has(.why)");
  await expect(dishes.nth(2)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const heights = () =>
    dishes.evaluateAll((cards) =>
      cards.slice(0, 3).map((card) => card.getBoundingClientRect().height),
    );
  const before = await heights();
  const first = dishes.first().locator("summary");
  await first.focus();
  await first.press("Space");
  await expect(dishes.first().locator(".why ul")).toBeVisible();
  await expect(page.locator(".why[open]")).toHaveCount(1);
  const after = await heights();
  expect(after[0]).toBeGreaterThan(before[0]);
  expect(after.slice(1)).toEqual(before.slice(1));
  await first.press("Enter");
  await expect(page.locator(".why[open]")).toHaveCount(0);
  expect(await heights()).toEqual(before);
});

test("the empty cart can reopen immediately and filters preview the typed search", async ({
  page,
}) => {
  await signIn(page);
  const cart = page.getByRole("button", { name: "Cart", exact: true });
  const panel = page.getByRole("dialog", { name: "Your order" });
  await expect(cart).toBeEnabled();
  await cart.focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cart).toBeFocused();
  await page.keyboard.press("Enter");
  await panel.getByRole("button", { name: "Browse menu" }).click();
  const search = page.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("dosa");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const filterCount = page.locator(".filter-count");
  const price = page.getByLabel("Max price per dish");
  await price.fill("1");
  await expect(filterCount).toContainText("No matches");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(price).toHaveValue("");
  await price.fill("300");
  await expect(filterCount).toHaveText(/^[1-9]\d* dish/);
  const count = await filterCount.locator("strong").innerText();
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.locator(".result-count")).toHaveText(
    count + (count === "1" ? " dish" : " dishes"),
  );
  await expect(page.locator("#results-title")).toContainText("dosa");
  await expect(page.getByText("No peanut", { exact: true })).toBeVisible();
});

async function scan(page: Page, state: string) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          a.playState !== "running" ||
          a.effect?.getTiming().iterations === Infinity,
      ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(tags)
    .analyze();
  const found = violations.flatMap((v) =>
    v.nodes.map(
      (n) => `${state}: ${v.id} at ${n.target.join(" ")}: ${n.failureSummary}`,
    ),
  );
  expect(found).toEqual([]);
}
// With the System choice, both system settings.
async function audit(page: Page, state: string) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect.poll(() => theme(page)).toBe(colorScheme);
    await scan(page, `${state} (${colorScheme})`);
  }
}

test("the theme switch overrides the system setting and is remembered", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await signIn(page);
  expect(await theme(page)).toBe("light");
  const firstAdd = page.locator(".dish .add").first();
  const panel = page.locator('.discover[data-home="true"]');
  const activeMode = panel.locator('.modes [aria-pressed="true"]');
  await expect(panel).toHaveCSS("background-color", "rgb(16, 63, 50)");
  await expect(activeMode).toHaveCSS("color", "rgb(218, 249, 148)");
  await expect(firstAdd).toHaveCSS("background-color", "rgb(17, 84, 63)");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(247, 249, 245)",
  );
  await expect(
    page.locator('meta[name="theme-color"]').first(),
  ).toHaveAttribute("content", "#f7f9f5");
  const preferences = page.getByRole("button", {
    name: "Profile and preferences",
  });
  await preferences.click();
  await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
  await page.getByRole("radio", { name: "Dark" }).check();
  expect(await theme(page)).toBe("dark");
  await scan(page, "preferences (dark chosen, system light)");
  await page.keyboard.press("Escape");
  await scan(page, "welcome (dark chosen, system light)");

  // Applied before first paint on the next visit, browser bar included.
  await page.reload();
  expect(await theme(page)).toBe("dark");
  await expect(
    page.locator('meta[name="theme-color"]').first(),
  ).toHaveAttribute("content", "#101b17");
  await expect(panel).toHaveCSS("background-color", "rgb(31, 71, 56)");
  await expect(activeMode).toHaveCSS("color", "rgb(218, 249, 148)");
  await expect(firstAdd).toHaveCSS("background-color", "rgb(216, 246, 148)");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(16, 27, 23)",
  );

  // The system setting can't override an explicit choice.
  await page.emulateMedia({ colorScheme: "dark" });
  await preferences.click();
  // A native radio group: arrow keys move the choice.
  await page.getByRole("radio", { name: "Dark" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
  expect(await theme(page)).toBe("light");
  await page.keyboard.press("Escape");
  await scan(page, "welcome (light chosen, system dark)");

  // System follows the setting again, including later changes.
  await preferences.click();
  await page.getByRole("radio", { name: "System" }).check();
  expect(await theme(page)).toBe("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => theme(page)).toBe("light");
});

test("limit chips show the temporary limits and remove one at a time", async ({
  page,
}) => {
  await signIn(page);
  await openQuickPicks(page);
  await page.getByRole("button", { name: /^Spicy veg under ₹300/ }).click();
  const limits = page.getByRole("group", { name: "Limits for this order" });
  // Vegetarian, no peanut and ₹500 are saved preferences: never removable here.
  await expect(
    limits.getByRole("button", { name: /^Remove limit/ }),
  ).toHaveText(["Up to ₹299", "Within 30 min", "Spice 4 or more"]);
  await audit(page, "limit chips");
  await page.getByRole("button", { name: "Search menu" }).click();
  const search = page.getByRole("searchbox");
  await search.fill("paneer");
  await search.press("Enter");
  await expect(page.locator("#results-title")).toBeFocused();
  await expect(page.locator(".dish").first()).toContainText(/paneer/i);
  for (const text of await page.locator(".price").allTextContents())
    expect(+text.replace(/\D/g, "")).toBeLessThan(300);
  await expect(page.locator(".dish").filter({ hasText: "₹409" })).toHaveCount(
    0,
  );
  const ask = page.getByRole("button", { name: "Ask Genie" });
  if (await ask.isEnabled()) {
    await ask.click();
    await page.getByLabel("Message Genie").fill("dosa for lunch");
    await page.getByRole("button", { name: "Search menu" }).click();
    await expect(search).toHaveValue("paneer");
    await ask.click();
    await expect(page.getByLabel("Message Genie")).toHaveValue(
      "dosa for lunch",
    );
  }
  await openQuickPicks(page);
  await page.getByRole("button", { name: /^Spicy veg under/ }).click();
  await expect(page.locator("#reply")).toBeFocused();

  await limits
    .getByRole("button", { name: "Remove limit: Up to ₹299" })
    .click();
  await expect(
    page
      .locator("#reply")
      .getByText(/^Removed the ₹299 order limit\. Your saved preferences/),
  ).toBeVisible();
  await expect(
    limits.getByRole("button", { name: /^Remove limit/ }),
  ).toHaveText(["Within 30 min", "Spice 4 or more"]);
  // Focus moves to the next chip, so the keyboard can carry on.
  const next = limits.getByRole("button", {
    name: "Remove limit: Within 30 min",
  });
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(limits.getByRole("button")).toHaveText(["Spice 4 or more"]);
  await expect(
    limits.getByRole("button", { name: "Remove limit: Spice 4 or more" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(limits).toHaveCount(0);
  await expect(page.locator("#composer:focus, #menu-search:focus")).toHaveCount(
    1,
  );
});

test("Genie compares the visible picks and finds cheaper options without a cart edit", async ({
  page,
}) => {
  await signIn(page);
  await openQuickPicks(page);
  await page.getByRole("button", { name: /^Within 25 min/ }).click();
  const picks = page.locator("#reply .dish");
  await expect(picks).toHaveCount(3);
  const best = Math.min(
    ...(await picks.locator(".price").allTextContents()).map((t) =>
      Number(t.slice(1)),
    ),
  );
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const table = page.getByRole("table", { name: /Choose a dish/ });
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await scan(page, "comparison");
  await table.getByRole("button").nth(1).click();
  await expect(picks.nth(1)).toBeFocused();
  await page.getByRole("button", { name: "Fastest", exact: true }).click();
  await expect(page.locator("#reply .said")).toContainText(
    /fastest|same estimate/,
  );
  await page.getByRole("button", { name: "Spend less" }).click();
  await expect(page.locator("#reply .said")).toContainText(/save ₹/);
  await expect(picks.first()).toBeVisible();
  for (const price of await picks.locator(".price").allTextContents()) {
    expect(Number(price.slice(1))).toBeLessThan(best);
  }
  expect((await (await page.request.get("/api/cart")).json()).items).toEqual(
    [],
  );
  await page
    .getByRole("button", { name: "Remove limit: Within 25 min" })
    .click();
  await expect(page.locator(".order-limits")).toHaveCount(0);
});

test("only delivered orders can personalize Discover, and the setting takes effect immediately", async ({
  page,
}) => {
  await signIn(page);
  const add = page.locator(".dish .add");
  await expect(add.nth(1)).toBeVisible();
  const id = (await add.nth(1).getAttribute("id"))!.slice(4);
  const catalogue = await (await page.request.get("/api/discover")).json();
  const meal = catalogue.items.find(
    (item: { dish_id: string }) => item.dish_id === id,
  );
  // Supply a repeat history without waiting for the delivery simulation.
  const history = ["CANCELLED", "DELIVERED", "DELIVERED"].map((status, i) => ({
    order_id: randomUUID(),
    status,
    placed_at: new Date().toISOString(),
    total: meal.unit_price,
    receipt: {
      items: [
        i === 0
          ? catalogue.items.find(
              (item: { dish_id: string }) => item.dish_id !== id,
            )
          : meal,
      ],
    },
  }));
  await page.route("**/api/orders", (r) => r.fulfill({ json: history }));
  await page.reload();
  await expect(page.locator(".repeat-meal")).toContainText(meal.name);
  const familiar = page.locator("#dish-" + id);
  await familiar.getByText("Why this fits").click();
  await expect(familiar).toContainText(
    "You’ve ordered this dish more than once.",
  );
  await page.getByRole("button", { name: "Profile and preferences" }).click();
  const opt = page.getByRole("checkbox", { name: /Suggest my usual dishes/ });
  await opt.uncheck();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.locator(".repeat-meal")).toHaveCount(0);
  await expect(page.locator(".why")).not.toContainText([
    "You’ve ordered this dish more than once.",
  ]);
});

test("the cart stays reachable after the notice clears and a new limit still needs review", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Use a separate basket and a saved budget above both servings.
  await page.goto("/");
  await page.getByRole("button", { name: /Create an account/ }).click();
  await page.getByLabel("Email").fill(randomUUID() + "@example.com");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByLabel("Budget").fill("700");
  await page.getByRole("button", { name: "peanut", exact: true }).click();
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await openQuickPicks(page);
  const preset = page.getByRole("button", { name: /^Spicy veg under/ });
  await expect(preset).toContainText("Within 30 min");
  await preset.click();
  const add = page.getByRole("button", { name: /^Add Mysore/ }).first();
  const nav = page.getByRole("navigation", { name: "Menu and account" });
  const docked = await nav.evaluate(
    (el) => getComputedStyle(el).position === "fixed",
  );
  if (docked) {
    // Place Add just above the dock, where the new cart row will appear.
    const edge = await nav.evaluate((el) => el.getBoundingClientRect().top);
    await add.evaluate(
      (el, y) => window.scrollBy(0, el.getBoundingClientRect().bottom - y + 4),
      edge,
    );
  }
  await add.click();
  await expect(add).toContainText("1 in cart");
  if (docked) {
    await expect(add).toBeFocused();
    expect(
      await add.evaluate((el) => el.getBoundingClientRect().bottom),
    ).toBeLessThanOrEqual(
      await nav.evaluate((el) => el.getBoundingClientRect().top),
    );
  }
  await expect(page.locator(".notice")).toBeHidden();
  const cart = page.getByRole("button", { name: /Cart \(1\)/ });
  await expect(cart).toContainText("₹27 left of ₹299");
  // Check before clicking. Playwright will otherwise scroll a hidden cart into view.
  await expect(cart).toBeInViewport({ ratio: 1 });
  if (docked) {
    const portrait = page.viewportSize()!;
    await page.setViewportSize({
      width: portrait.height,
      height: portrait.width,
    });
    await expect(cart).toBeInViewport({ ratio: 1 });
    await expect(cart.locator(".cart-total")).toBeVisible();
    await page.setViewportSize(portrait);
    await expect(cart).toBeInViewport({ ratio: 1 });
  }
  const offset = await page.evaluate(() => window.scrollY);
  await cart.click();
  await page.keyboard.press("Escape");
  await expect(cart).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(offset);
  await cart.click();
  await page.getByRole("button", { name: /Increase Mysore/ }).click();
  const prompt = page.locator("#decision-note");
  await expect(prompt).toContainText("2 × Mysore Masala Dosa");
  await expect(prompt).toContainText("₹550");
  await page.getByRole("button", { name: "Approve new limit" }).click();
  await expect(
    page.getByRole("button", { name: /Confirm ₹544/ }),
  ).toBeVisible();
  expect(await (await page.request.get("/api/orders")).json()).toHaveLength(0);
});

test("a past order can be ordered again, re-checked, and placed only by the user", async ({
  page,
}) => {
  await signIn(page);
  // One cancelled order, made through the API.
  const post = (path: string, data: object = {}) =>
    page.request.post(path, { headers, data });
  expect((await post("/api/cart/items", { dish_id: "D2114" })).ok()).toBe(true);
  const quote = await (await post("/api/orders/preview")).json();
  const order = await (
    await post("/api/orders", { confirmation_id: quote.confirmation_id })
  ).json();
  expect((await post(`/api/orders/${order.order_id}/cancel`)).ok()).toBe(true);
  await page.reload();

  const open = page.getByRole("button", { name: "Your orders" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Your orders" });
  await expect(
    dialog.getByRole("heading", { name: "Sweet Corner 85" }),
  ).toBeVisible();
  await expect(dialog.getByText("Cancelled", { exact: true })).toBeVisible();
  await audit(page, "past orders");

  await dialog
    .getByRole("button", { name: /^Order again: Sweet Corner 85/ })
    .click();
  await expect(dialog).toBeHidden();
  await expect(
    page
      .locator("#reply")
      .getByText(/^Added 1 dish from order #\w+ at today’s prices/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Confirm ₹\d/ }),
  ).toBeVisible();
  // Nothing was placed: the Confirm button is still the only way.
  expect(await (await page.request.get("/api/orders")).json()).toHaveLength(1);

  await open.click();
  await expect(dialog.getByText(/Your cart already has dishes/)).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: /^Order again/ }),
  ).toBeDisabled();
});
