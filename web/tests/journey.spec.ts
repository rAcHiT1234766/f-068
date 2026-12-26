import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test("account, menu, edit, explicit checkout and live tracking", async ({
  page,
}, info) => {
  const email = randomUUID() + "@example.com",
    password = randomUUID();
  await page.goto("/");
  const field = page.getByLabel("Password", { exact: true });
  await page.getByLabel("Email").fill(email);
  await field.fill(password);
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: /Create an account/ }).click();
  await expect(field).toHaveAttribute("type", "password");
  await expect(field).toHaveValue("");
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await field.fill(password);
  await page.getByLabel("Budget").fill("950");
  await page.getByRole("button", { name: "peanut", exact: true }).click();
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeInViewport();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email").fill(email);
  await field.fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Search menu" }).click();
  const search = page.getByRole("searchbox", { name: "Search menu" });
  await search.fill("Mysore Masala Dosa");
  await search.press("Enter");
  await page.getByRole("button", { name: /^Add / }).first().click();
  const bag = page.getByRole("button", { name: /Cart \(/ });
  await bag.click();
  const cart = page.getByRole("dialog", { name: "Your order" });
  await expect(cart.locator('[aria-current="step"]')).toContainText("Cart");
  const minus = cart.getByRole("button", { name: /Decrease Mysore/ });
  await expect(minus).toBeDisabled();
  await expect(minus).toHaveAccessibleDescription(/Use Remove/);
  const plus = page.getByRole("button", { name: /Increase Mysore/ });
  await plus.click();
  await expect(page.locator(".quantity")).toHaveText("Quantity 2");
  await expect(page.locator(".quote")).toHaveCount(0);
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.locator(".quote")).toContainText("2 × Mysore");
  await expect(page.locator('.quote [aria-current="step"]')).toContainText(
    "Review",
  );
  await page.getByRole("button", { name: "Edit cart" }).click();
  await expect(page.getByRole("button", { name: "Review order" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Back to confirmation" }).click();
  await expect(page.locator(".quote")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await expect(page.getByRole("button", { name: /Confirm ₹/ })).toBeEnabled();
  if (info.project.use.browserName === "chromium")
    await page.screenshot({
      path: info.outputPath("checkout.png"),
      animations: "disabled",
    });
  await page.getByRole("button", { name: /Confirm ₹/ }).click();
  const tracking = page.locator(".tracking");
  await expect(tracking).toHaveAttribute("data-status", "PLACED");
  await tracking.getByRole("button", { name: "Track order" }).click();
  await expect(tracking.locator(".track")).toBeVisible();
  await expect(
    tracking.getByRole("button", { name: "Hide tracking" }),
  ).toBeInViewport({ ratio: 1 });
  await page.reload();
  await expect(tracking).toHaveAttribute("data-status", "ACCEPTED", {
    timeout: 22000,
  });
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(tracking).toHaveAttribute("data-status", "CANCELLED");
  await expect(tracking.getByRole("heading")).toHaveText("Cancelled");
});
