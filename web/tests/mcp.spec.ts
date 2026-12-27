import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("MCP playground runs all eight tools in a separate sandbox", async ({
  page,
}) => {
  // Validate copy actions without putting a credential on the machine's clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          const endpoint = new URL("/mcp", location.origin).href;
          if (text !== endpoint && !/^[A-Za-z0-9_-]{43}$/.test(text))
            throw Error("Invalid clipboard data");
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("link", { name: "MCP playground" }).click();
  await expect(
    page.getByRole("heading", { name: "MCP playground" }),
  ).toBeVisible();
  const endpoint = new URL("/mcp", page.url()).href;
  await expect(page.getByText(endpoint, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Copy endpoint" }).click();
  await expect(page.getByText("Copied", { exact: true })).toBeVisible();
  const run = page.locator(".mcp-run button");
  await expect(run).toBeDisabled();
  const methods: string[] = [];
  let sentCookie = false;
  await page
    .context()
    .addCookies([{ name: "twiggy", value: "browser-only", url: page.url() }]);
  page.on("request", (req) => {
    if (req.url() === endpoint) methods.push(req.postDataJSON().method);
  });
  await page.route("**/mcp", async (route) => {
    if (await route.request().headerValue("cookie")) sentCookie = true;
    await route.continue();
  });
  await page.getByRole("button", { name: "Generate sandbox token" }).click();
  await expect(page.getByRole("button", { name: "Copy token" })).toBeVisible();
  await page.getByRole("button", { name: "Copy token" }).click();
  await expect(page.locator(".mcp-access > div").nth(1)).toContainText(
    "Copied",
  );
  expect(methods).toEqual([
    "initialize",
    "notifications/initialized",
    "tools/list",
  ]);
  const field = page.getByLabel("Arguments (JSON)", { exact: true });
  await field.fill("{");
  await run.click();
  await expect(page.getByRole("alert")).toContainText("valid JSON");
  await expect(field).toHaveValue("{");
  await page.getByRole("button", { name: "Reset example" }).click();
  for (const tool of [
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
  ]) {
    const select = page.getByRole("combobox", { name: "Tool" });
    if (await select.isVisible()) await select.selectOption(tool);
    else await page.getByRole("button", { name: tool, exact: true }).click();
    if (tool === "place_order")
      await expect(page.getByText(/Place this order for/)).toBeVisible();
    await run.click();
    await expect(page.getByText(/Success ·/)).toBeVisible();
  }
  expect(methods.filter((method) => method === "tools/call")).toHaveLength(8);
  expect(sentCookie).toBe(false);
  await expect(page.getByLabel("Tool response")).toContainText("CANCELLED");
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual(
    [],
  );
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.route("**/mcp", (route) =>
    route.fulfill({ status: 401, json: { code: "UNAUTHORIZED" } }),
  );
  await page.getByRole("combobox", { name: "Tool" }).selectOption("view_cart");
  await run.click();
  await expect(page.getByRole("alert")).toContainText("expired");
  await expect(run).toBeDisabled();
  await page.reload();
  await expect(run).toBeDisabled();
  await page.route("**/api/eval/token", (route) =>
    route.fulfill({ status: 401, json: { code: "UNAUTHORIZED" } }),
  );
  await page.getByRole("button", { name: "Generate sandbox token" }).click();
  await expect(page.getByRole("alert")).toContainText("disabled");
});
