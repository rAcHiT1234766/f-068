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
  await page.getByText("Already have an account? Sign in").click();
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByLabel("Search menu")).toBeVisible();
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

test("every screen passes axe and reflows without sideways scrolling", async ({
  page,
}, info) => {
  const mobile = info.project.name === "phone";
  await page.goto("/");
  await expect(page.getByLabel("Email")).toBeVisible();
  await audit(page, "sign up");

  await signIn(page);
  await audit(page, "welcome");

  const search = page.getByLabel("Search menu");
  await search.fill("paneer");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: /^Add / }).first(),
  ).toBeVisible();
  await audit(page, "results");

  await page.getByRole("button", { name: /^Add / }).first().click();
  if (mobile) await page.getByRole("button", { name: /Cart \(/ }).click();
  await expect(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  await audit(page, "cart");
  if (mobile) await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Profile and preferences" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await audit(page, "preferences");
  await page.keyboard.press("Escape");

  // WCAG 1.4.10: content reflows at 320 CSS px (1280px at 400% zoom).
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await fits(page)).toBeTruthy();
});

test("the first Tab reaches a skip link that moves focus to the message box", async ({
  page,
}) => {
  await page.goto("/");
  await signIn(page);
  await page.locator("body").focus();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: /Skip to/ });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#composer:focus, #menu-search:focus")).toHaveCount(
    1,
  );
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
  await signIn(page);
  const search = page.getByLabel("Search menu");
  await search.fill("paneer");
  await search.press("Enter");
  const add = page.getByRole("button", { name: /^Add / }).first();
  await expect(add).toBeVisible();
  await add.click();
  await expect(
    page
      .getByRole("button", { name: /Cart \(/ })
      .or(page.getByRole("heading", { name: "Your order" })),
  ).toBeVisible();
  expect(await fits(page)).toBeTruthy();
});
