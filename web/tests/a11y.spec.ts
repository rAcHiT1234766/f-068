import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

// WCAG 2.2 AA rules that axe can decide automatically. Manual checks
// (screen reader wording, focus order) are described in the README.
const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// Sign-up is rate limited per address, so this file creates one account
// per project and each test signs in through the page instead.
const account = { email: "", password: "" };
test.beforeAll(async ({ playwright }, info) => {
  account.email = randomUUID() + "@example.com";
  account.password = randomUUID();
  const api = await playwright.request.newContext({
    baseURL: info.project.use.baseURL,
  });
  const r = await api.post("/api/auth/signup", {
    headers: { "X-Twiggy": "1" },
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
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Search menu" })).toBeVisible();
}

async function audit(page: Page, state: string) {
  const found: string[] = [];
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    // theme.ts follows the system setting into data-theme.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
      .toBe(colorScheme);
    // Measure settled colours, not a frame of a fade or colour transition.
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
    for (const v of violations)
      for (const n of v.nodes)
        found.push(
          `${state} (${colorScheme}): ${v.id} at ${n.target.join(" ")}: ${n.failureSummary}`,
        );
  }
  expect(found).toEqual([]);
}

function fits(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= innerWidth,
  );
}

test("sign-in fits short screens without scrolling", async ({ page }) => {
  const sizes =
    page.viewportSize()!.width < 768
      ? [
          [320, 568],
          [390, 640],
          [568, 320],
          [844, 390],
        ]
      : [
          [1024, 600],
          [1366, 650],
          [1536, 730],
          [1920, 760],
        ];
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByLabel("Email")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth - innerWidth,
      y: document.documentElement.scrollHeight - innerHeight,
    }));
    expect(overflow, `${width}×${height}`).toEqual({ x: 0, y: 0 });
    await expect(page.locator(".entry-main")).toBeInViewport({ ratio: 1 });
  }
});

test("every screen passes axe and reflows without sideways scrolling", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByLabel("Email")).toBeVisible();
  await audit(page, "sign in");
  await page.getByRole("button", { name: /Create an account/ }).click();
  await expect(
    page.getByRole("button", { name: "Create account", exact: true }),
  ).toBeInViewport();
  await audit(page, "sign up");
  await page.getByText("Already have an account? Sign in").click();
  await expect(page.getByLabel("Email")).toBeFocused();

  await signIn(page);
  await audit(page, "welcome");

  await page.getByRole("button", { name: "Search menu" }).click();
  const search = page.getByRole("searchbox", { name: "Search menu" });
  await search.fill("paneer");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: /^Add / }).first(),
  ).toBeVisible();
  await audit(page, "results");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await audit(page, "filters");
  const price = page.getByLabel("Max price per dish");
  await price.fill("1");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("No matching dishes")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Sort by").selectOption("price");
  const prices = (await page.locator(".price").allTextContents()).map((t) =>
    Number(t.slice(1)),
  );
  expect(prices).toEqual([...prices].sort((a, b) => a - b));

  await page.getByRole("button", { name: /^Add / }).first().click();
  await page.getByRole("button", { name: /Cart \(/ }).click();
  await expect(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  await audit(page, "cart");
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Profile and preferences" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await audit(page, "preferences");
  await page.keyboard.press("Escape");

  // WCAG 1.4.10: content reflows at 320 CSS px (1280px at 400% zoom).
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await fits(page)).toBeTruthy();
});

test("delivery settings keep Save fixed, guide corrections and preserve the menu position", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await signIn(page);
  await page.getByRole("button", { name: "Full menu" }).click();
  await page.locator(".dish").first().waitFor();
  const deliver = page.getByRole("button", { name: /Delivering to/ });
  await deliver.click();
  const box = page.getByRole("dialog", { name: "Your preferences" });
  const save = box.getByRole("button", { name: "Save preferences" });
  const expected = await save.boundingBox();
  await box.getByText("Delivery coordinates (optional)").click();
  await box.getByLabel("Latitude").fill("30");
  await save.click();
  await expect(box.getByLabel("Longitude")).toBeFocused();
  await expect(box.getByRole("alert")).toContainText("clear latitude");
  await box.getByLabel("Latitude").clear();
  const budget = box.getByLabel("Budget per order");
  await budget.fill("0");
  await save.click();
  await expect(budget).toBeFocused();
  await expect(box.getByRole("alert")).toContainText("whole amount");
  await box.getByRole("radio", { name: "Light" }).scrollIntoViewIfNeeded();
  expect(await save.boundingBox()).toEqual(expected);
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  const offset = await page.evaluate(() => {
    window.scrollTo(0, 350);
    return window.scrollY;
  });
  // Activate the same button without moving the mobile viewport to the header.
  await deliver.evaluate((button: HTMLButtonElement) => button.click());
  await expect(budget).toHaveValue("500");
  await box.getByLabel("Address label").fill("Home");
  const refreshed = page.waitForResponse((r) =>
    r.url().endsWith("/api/discover"),
  );
  await save.click();
  await refreshed;
  await expect(box).toBeHidden();
  await expect(page.getByRole("heading", { name: "All dishes" })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toEqual(offset);
});

test("the first Tab still skips to the input with reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await signIn(page);
  await expect(
    page.getByRole("button", { name: "Back to search" }),
  ).toHaveCount(0);
  await page.locator("body").focus();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", {
    name: /Skip to (message box|menu search)/,
  });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#composer:focus, #menu-search:focus")).toHaveCount(
    1,
  );
  await page.getByRole("button", { name: "Search menu" }).click();
  await page.getByRole("searchbox").fill("paneer");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.locator("#results-title")).toBeFocused();
  await expect(page.locator(".dish").first()).toBeVisible();
  expect(
    await page
      .locator(".workspace")
      .evaluate((el) => el.getAnimations({ subtree: true }).length),
  ).toBe(0);
});

test("Genie coming online keeps the user's menu search and focus", async ({
  page,
}) => {
  let connected!: () => void;
  const ready = new Promise<void>((resolve) => {
    connected = resolve;
  });
  await page.route("**/ready", async (route) => {
    await ready;
    await route.fulfill({ json: { ready: true, model: "test" } });
  });
  await page.goto("/");
  await signIn(page);
  const input = page.getByRole("searchbox");
  await input.fill("dosa");
  connected();
  await expect(page.getByRole("button", { name: "Ask Genie" })).toBeEnabled();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("dosa");
});

test("the app still fits at 200% browser text size", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Font emulation requires the Chrome DevTools Protocol.",
  );
  // The browser's own text-size setting, which rem units, media queries and
  // container queries all follow (unlike page zoom, it keeps the viewport).
  const cdp = await context.newCDPSession(page);
  await cdp.send("Page.enable");
  await cdp.send("Page.setFontSizes", {
    fontSizes: { standard: 32, fixed: 26 },
  });
  await page.goto("/");
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(await fits(page)).toBeTruthy();
  await page.getByRole("button", { name: /Create an account/ }).click();
  expect(await fits(page)).toBeTruthy();
  await page.getByText("Already have an account? Sign in").click();
  await signIn(page);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("button", { name: "Close filters" }).focus();
  await page.keyboard.press("Tab");
  const priceField = page.getByLabel("Max price per dish");
  await expect(priceField).toBeFocused();
  // Viewport intersection alone misses a sticky footer covering the field.
  await expect
    .poll(() =>
      priceField.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return (
          document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          ) === el
        );
      }),
    )
    .toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Search menu" }).click();
  const search = page.getByRole("searchbox", { name: "Search menu" });
  await search.fill("paneer");
  await search.press("Enter");
  const add = page.getByRole("button", { name: /^Add / }).first();
  await expect(add).toBeVisible();
  await add.scrollIntoViewIfNeeded();
  await expect(add).toBeInViewport({ ratio: 0.95 });
  expect(
    await page
      .locator(".dish")
      .first()
      .evaluate((el) => el.parentElement!.clientHeight),
  ).toBeGreaterThan(300);
  await add.focus();
  const beforeAdd = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Added to cart ·/)).toBeVisible();
  await expect(add).toBeFocused();
  expect(
    Math.abs((await page.evaluate(() => window.scrollY)) - beforeAdd),
  ).toBeLessThan(3);
  await expect(
    page
      .getByRole("button", { name: /Cart \(/ })
      .or(page.getByRole("heading", { name: "Your order" })),
  ).toBeVisible();
  expect(await fits(page)).toBeTruthy();
});
