import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const headers = { "X-Twiggy": "1" };

// Sign-up is rate limited, so one account per project, used in file order:
// theme, then limit chips, then ordering again.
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
  await page.getByText("Already have an account? Sign in").click();
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByLabel("Search menu")).toBeVisible();
}
const theme = (page: Page) =>
  page.evaluate(() => document.documentElement.dataset.theme);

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
  ).toHaveAttribute("content", "#152020");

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
  await page.getByRole("button", { name: /^Spicy veg under ₹300/ }).click();
  const limits = page.getByRole("group", { name: "Limits for this order" });
  // Vegetarian, no peanut and ₹500 are saved preferences: never removable here.
  await expect(limits.getByRole("button")).toHaveText([
    "Up to ₹299",
    "Within 30 min",
    "Spice 4 or more",
  ]);
  await audit(page, "limit chips");

  await limits
    .getByRole("button", { name: "Remove limit: Up to ₹299" })
    .click();
  await expect(
    page.getByText(/^Removed the ₹299 order limit\. Your saved preferences/),
  ).toBeVisible();
  await expect(limits.getByRole("button")).toHaveText([
    "Within 30 min",
    "Spice 4 or more",
  ]);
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
  expect(await page.evaluate(() => document.activeElement?.id)).toMatch(
    /^(composer|menu-search)$/,
  );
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
    page.getByText(/^Added 1 dish from order #\w+ at today’s prices/),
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
