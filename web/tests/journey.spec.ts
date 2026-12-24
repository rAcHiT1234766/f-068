import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test("account, menu, edit, explicit checkout and live tracking", async ({
  page,
}, info) => {
  const mobile = info.project.name === "phone";
  const email = randomUUID() + "@example.com",
    password = randomUUID();
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Budget").fill("950");
  await page.getByRole("button", { name: "peanut", exact: true }).click();
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await page.getByRole("button", { name: "Profile and preferences" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByText("Already have an account? Sign in").click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const search = page.getByLabel("Search menu");
  await search.fill("Mysore Masala Dosa");
  await search.press("Enter");
  await page.getByRole("button", { name: /^Add / }).first().click();
  const bag = page.getByRole("button", { name: /Cart \(/ });
  if (mobile) await bag.click();
  const plus = page.getByRole("button", { name: /Increase Mysore/ });
  await plus.click();
  if (mobile) await bag.click();
  await expect(page.locator(".quantity")).toHaveText("Quantity 2");
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.locator(".quote")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await expect(page.getByRole("button", { name: /Confirm ₹/ })).toBeEnabled();
  if (info.project.use.browserName === "chromium")
    await page.screenshot({
      path: "evidence/" + info.project.name + "-review.png",
      animations: "disabled",
    });
  await page.getByRole("button", { name: /Confirm ₹/ }).click();
  const tracking = page.locator(".tracking");
  await expect(tracking).toHaveAttribute("data-status", "PLACED");
  await page.reload();
  await expect(tracking).toHaveAttribute("data-status", "ACCEPTED", {
    timeout: 22000,
  });
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(tracking).toHaveAttribute("data-status", "CANCELLED");
  await expect(tracking.getByRole("heading")).toHaveText("Cancelled");
});
