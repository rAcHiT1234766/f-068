import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { openQuickPicks } from "./quickPicks.ts";

async function diner(page: Page) {
  const signup = await page.request.post("/api/auth/signup", {
    headers: { "X-Twiggy": "1" },
    data: {
      email: randomUUID() + "@example.com",
      password: randomUUID(),
      profile: {
        city: "Bengaluru",
        diet: "veg",
        budget: 700,
        allergens: ["peanut"],
        address: "",
        lat: null,
        lng: null,
        personalization: true,
      },
    },
  });
  expect(signup.ok()).toBeTruthy();
}
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.flatMap((v) =>
      v.nodes.map((n) => [v.id, n.target, n.failureSummary]),
    ),
  ).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

test("opening, menu and order history recover independently without reloading", async ({
  page,
}) => {
  await diner(page);
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await page.route("**/api/profile", (route) => route.abort(), { times: 1 });
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route(
    "**/api/discover",
    async (route) => {
      await pending;
      await route.abort();
    },
    { times: 1 },
  );
  await page.goto("/");
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  await accessible(page);
  await retry.press("Enter");
  try {
    await expect(
      page.getByRole("status").filter({ hasText: "Finding dishes" }),
    ).toBeVisible();
    await expect(page.locator(".placeholder")).toHaveCount(3);
    await accessible(page);
  } finally {
    finish();
  }
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.locator(".dish .add").first()).toBeEnabled();
  await expect(page.locator("#results")).toBeFocused();
  await page.route("**/api/orders", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Your orders" }).click();
  const orders = page.getByRole("dialog", { name: "Your orders" });
  await expect(orders.getByRole("alert")).toBeVisible();
  await expect(orders.getByText("No orders yet")).toHaveCount(0);
  await orders.getByRole("button", { name: "Retry orders" }).click();
  await expect(orders.getByText("No orders yet")).toBeVisible();
});

test("offline browsing and interrupted chat preserve the draft without replaying a turn", async ({
  page,
  context,
}) => {
  await diner(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/ready", (route) =>
    route.fulfill({ json: { ready: true, model: "test" } }),
  );
  let dropArt = true;
  await page.route(/\/(mains|sides|specials)[\w-]*\.webp$/, (route) =>
    dropArt ? route.abort() : route.continue(),
  );
  let writes = 0;
  await page.route("**/api/chat", async (route) => {
    writes++;
    await route.fulfill({
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({
          turn: "1",
          seq: 1,
          type: "assistant_delta",
          text: "Checking",
        }) + "\n",
    });
  });
  await page.goto("/");
  const draft = page.getByLabel("Message Genie");
  const send = page.getByRole("button", { name: "Send message" });
  const text = "Show me dosas within 25 minutes";
  await draft.fill(text);
  await expect(send).toBeEnabled();
  await context.setOffline(true);
  await expect(page.locator(".connection")).toContainText("offline");
  await expect(send).toBeDisabled();
  await expect(page.locator(".dish .add").first()).toBeDisabled();
  await accessible(page);
  await page.getByRole("button", { name: "Search menu" }).click();
  // "Dosa" also matches restaurant names and can rank a paneer dish first at dinner.
  await page.getByRole("searchbox").fill("Mysore Masala Dosa");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.locator(".dish-name").first()).toContainText(
    /Mysore Masala Dosa/i,
  );
  const art = page.locator(".dish .food-art").first();
  await expect(art.locator("svg")).toBeVisible();
  await page.getByRole("button", { name: "Ask Genie" }).click();
  dropArt = false;
  await context.setOffline(false);
  await expect
    .poll(() =>
      art.locator("img").evaluate((el: HTMLImageElement) => el.naturalWidth),
    )
    .toBeGreaterThan(0);
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  await refresh.click();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue(text);
  expect(writes).toBe(0);
  await send.click();
  await expect(page.locator("#failure")).toBeFocused();
  await expect(draft).toHaveValue(text);
  await refresh.press("Enter");
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue(text);
  expect(writes).toBe(1);
});

test("recovering a lost confirmation response reads the placed order exactly once", async ({
  page,
}) => {
  await diner(page);
  await page.goto("/");
  await openQuickPicks(page);
  await page.getByRole("button", { name: /^Spicy veg under/ }).click();
  await page
    .getByRole("button", { name: /^Add Mysore/ })
    .first()
    .click();
  await page.getByRole("button", { name: /Cart \(1\)/ }).click();
  await page.getByRole("button", { name: "Review order" }).click();
  const confirm = page.getByRole("button", { name: /^Confirm ₹272/ });
  await expect(confirm).toBeEnabled();
  let confirmations = 0;
  await page.route("**/api/chat", async (route) => {
    confirmations++;
    const response = await route.fetch();
    expect(await response.text()).toContain("order_placed");
    await route.abort();
  });
  await confirm.click();
  await expect(page.locator("#failure")).toBeFocused();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.locator(".tracking")).toBeVisible();
  await expect(page.locator("#failure")).toHaveCount(0);
  await expect(confirm).toHaveCount(0);
  expect(await (await page.request.get("/api/orders")).json()).toHaveLength(1);
  expect(confirmations).toBe(1);
});
