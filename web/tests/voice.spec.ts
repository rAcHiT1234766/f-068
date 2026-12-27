import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { openQuickPicks } from "./quickPicks.ts";

// A scripted recognition engine: real browsers need a microphone and a speech service.
function fakeSpeech(page: Page, mode: "say" | "deny" | "none", words = "") {
  return page.addInitScript(
    ({ mode, words }) => {
      const w = window as unknown as Record<string, unknown>;
      w.__spoken = [];
      w.__cancelled = 0;
      // Only the script below can listen, even if the browser exposes both names.
      for (const name of ["SpeechRecognition", "webkitSpeechRecognition"])
        Object.defineProperty(window, name, {
          value: undefined,
          configurable: true,
          writable: true,
        });
      // Some headless engines have no speech APIs. Install the missing pieces
      // before wiring up recognition so dictation tests also work there.
      if (!w.speechSynthesis) w.speechSynthesis = {};
      if (!w.SpeechSynthesisUtterance)
        w.SpeechSynthesisUtterance = class {
          text: string;
          onend?: () => void;
          constructor(text: string) {
            this.text = text;
          }
          dispatchEvent(event: Event) {
            if (event.type === "end") this.onend?.();
          }
        };
      speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
        (w.__spoken as string[]).push(u.text);
        w.__finish = () => u.dispatchEvent(new Event("end"));
      };
      speechSynthesis.cancel = () => {
        w.__cancelled = Number(w.__cancelled) + 1;
      };
      if (mode === "none") return;
      w.SpeechRecognition = class {
        onresult?: (e: unknown) => void;
        onerror?: (e: unknown) => void;
        onend?: () => void;
        start() {
          setTimeout(() => {
            if (mode === "deny") {
              this.onerror?.({ error: "not-allowed" });
              this.onend?.();
              return;
            }
            const [first, ...rest] = words.split(" ");
            this.onresult?.({
              resultIndex: 0,
              results: [{ isFinal: false, 0: { transcript: first } }],
            });
            this.onresult?.({
              resultIndex: 0,
              results: [
                { isFinal: true, 0: { transcript: first } },
                { isFinal: true, 0: { transcript: rest.join(" ") } },
              ],
            });
          }, 50);
        }
        stop() {
          this.onend?.();
        }
        abort() {}
      };
    },
    { mode, words },
  );
}
async function signUp(page: Page) {
  // Enable dictation in both tabs without a model key. Cart and checkout use the server.
  await page
    .context()
    .route("**/ready", (route) =>
      route.fulfill({ json: { ready: true, model: "test" } }),
    );
  await page.goto("/");
  await page.getByRole("button", { name: /Create an account/ }).click();
  await page.getByLabel("Email").fill(randomUUID() + "@example.com");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Search menu" })).toBeVisible();
  await expect(page.getByLabel("Message Genie")).toBeVisible();
}
function countChats(page: Page) {
  const seen = { n: 0 };
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/chat")) seen.n++;
  });
  return seen;
}

test("dictation fills an editable transcript and never sends by itself", async ({
  page,
}) => {
  await fakeSpeech(page, "say", "masala dosa within fifteen minutes");
  await signUp(page);
  const chats = countChats(page);
  await page.getByRole("button", { name: "Speak to Genie" }).click();
  await expect(page.getByRole("status")).toContainText("Listening");
  await expect(page.getByRole("status")).toContainText("keeps no audio");
  const box = page.getByLabel("Message Genie");
  await expect(box).toHaveValue("masala dosa within fifteen minutes");
  await page.getByRole("button", { name: "Stop listening" }).click();
  await expect(page.getByRole("status")).toHaveCount(0);
  await box.fill("masala dosa within 20 minutes");
  await expect(box).toHaveValue("masala dosa within 20 minutes");
  expect(chats.n).toBe(0);
});

test("a denied microphone and a browser without speech keep typing available", async ({
  page,
}) => {
  await fakeSpeech(page, "deny");
  await signUp(page);
  await page.getByRole("button", { name: "Speak to Genie" }).click();
  await expect(
    page.getByText("Microphone access is blocked. You can keep typing."),
  ).toBeVisible();
  await page.getByLabel("Message Genie").fill("dosa");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();

  const other = await page.context().newPage();
  await fakeSpeech(other, "none");
  await other.goto("/");
  await expect(other.getByLabel("Message Genie")).toBeVisible();
  await expect(
    other.getByRole("button", { name: "Speak to Genie" }),
  ).toHaveCount(0);
});

const spoken = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

test("search and checkout are silent until Listen is pressed, even after the old speaker setting", async ({
  page,
}) => {
  await fakeSpeech(page, "say");
  await page.addInitScript(() =>
    localStorage.setItem("twiggy-read-aloud", "1"),
  );
  await signUp(page);
  await openQuickPicks(page);
  await page.getByRole("button", { name: /^Spicy veg under/ }).click();
  const listen = page.getByRole("button", {
    name: "Listen to Genie’s reply",
    exact: true,
  });
  await expect(listen).toBeEnabled();
  expect(await spoken(page)).toEqual([]);
  await listen.click();
  expect(await spoken(page)).toEqual([
    expect.stringContaining("Mysore Masala Dosa"),
  ]);
  await page
    .getByRole("button", { name: "Stop reading Genie’s reply", exact: true })
    .click();
  await expect(listen).toBeEnabled();
  expect(
    await page.evaluate(
      () => (window as unknown as { __cancelled: number }).__cancelled,
    ),
  ).toBe(1);
  await page
    .getByRole("button", { name: /^Add Mysore/ })
    .first()
    .click();
  await page.getByRole("button", { name: /Cart \(/ }).click();
  await page.getByRole("button", { name: "Review order" }).click();
  const summary = page.getByRole("button", { name: "Listen to order summary" });
  await expect(summary).toBeEnabled();
  expect(await spoken(page)).toHaveLength(1);
  await summary.click();
  expect((await spoken(page))[1]).toContain("Total 272 rupees");
  await page.evaluate(() =>
    (window as unknown as { __finish: () => void }).__finish(),
  );
  await expect(summary).toBeEnabled();
  await page.getByText("Conversation history", { exact: true }).click();
  await page
    .getByRole("button", { name: "Listen to Genie’s reply 1", exact: true })
    .click();
  expect((await spoken(page))[2]).toContain("Mysore Masala Dosa");
  await page.getByRole("button", { name: "Profile and preferences" }).click();
  await expect(
    page.getByRole("checkbox", { name: /Read order summaries aloud/ }),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(summary).toBeVisible();
  await page.reload();
  await expect(summary).toBeVisible();
  expect(await spoken(page)).toEqual([]);
});

test("opt-in reads only new order summaries and a spoken yes cannot confirm checkout", async ({
  page,
}) => {
  await fakeSpeech(page, "say", "yes place it");
  await signUp(page);
  const preference = page.getByRole("checkbox", {
    name: /Read order summaries aloud/,
  });
  await page.getByRole("button", { name: "Profile and preferences" }).click();
  await expect(preference).not.toBeChecked();
  await preference.check();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Profile and preferences" }).click();
  await expect(preference).toBeChecked();
  await page.keyboard.press("Escape");
  await openQuickPicks(page);
  await page.getByRole("button", { name: /^Spicy veg under/ }).click();
  await expect(
    page.getByRole("button", { name: "Listen to Genie’s reply", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Search menu" }).click();
  const search = page.getByRole("searchbox", { name: "Search menu" });
  await search.fill("Mysore Masala Dosa");
  await search.press("Enter");
  await page.getByRole("button", { name: /^Add / }).first().click();
  await page.getByRole("button", { name: /Cart \(/ }).click();
  expect(await spoken(page)).toEqual([]);
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByRole("button", { name: /Confirm ₹/ })).toBeEnabled();
  await expect
    .poll(() => page.evaluate(() => (window as never)["__spoken"]))
    .toContainEqual(
      expect.stringMatching(
        /^1 Mysore Masala Dosa.*\. Total \d+ rupees, about \d+ minutes\. Tap Confirm/,
      ),
    );
  const chats = countChats(page);
  await expect(
    page.getByRole("button", { name: "Stop reading order summary" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Speak to Genie" }).click();
  expect(
    await page.evaluate(
      () => (window as unknown as { __cancelled: number }).__cancelled,
    ),
  ).toBe(1);
  await expect(page.getByLabel("Message Genie")).toHaveValue("yes place it");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("Voice can’t approve an order. Tap Confirm to place it."),
  ).toBeVisible();
  expect(chats.n).toBe(0);
  expect(await (await page.request.get("/api/orders")).json()).toEqual([]);
  await expect(page.getByRole("button", { name: /Confirm ₹/ })).toBeEnabled();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Listen to order summary" }),
  ).toBeEnabled();
  expect(await spoken(page)).toEqual([]);
  await page.getByRole("button", { name: "Profile and preferences" }).click();
  await preference.uncheck();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Decline" }).click();
  await page.getByRole("button", { name: /Cart \(/ }).click();
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(
    page.getByRole("button", { name: "Listen to order summary" }),
  ).toBeEnabled();
  expect(await spoken(page)).toEqual([]);
});
