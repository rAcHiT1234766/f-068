import { expect, type Page } from "@playwright/test";

// Wide menus show the presets directly. Phones disclose the same controls.
export async function openQuickPicks(page: Page) {
  await page.getByRole("group", { name: "How to find dishes" }).waitFor();
  const toggle = page.getByRole("button", { name: "Quick picks" });
  if (await toggle.isVisible()) {
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
}
