import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

// A scripted recognition engine: real browsers need a microphone and a speech service.
function fakeSpeech(page: Page, mode: "say" | "deny" | "none", words = "") {
  return page.addInitScript(
    ({ mode, words }) => {
      const w = window as unknown as Record<string, unknown>;
      w.__spoken = [];
      // Chromium ships both names; remove both so only the script below can listen.
      for (const name of ["SpeechRecognition", "webkitSpeechRecognition"])
        Object.defineProperty(window, name, {
          value: undefined,
          configurable: true,
          writable: true,
        });
      speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
        (w.__spoken as string[]).push(u.text);
      };
      speechSynthesis.cancel = () => undefined;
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
            const [first] = words.split(" ");
            this.onresult?.({
              resultIndex: 0,
              results: [{ isFinal: false, 0: { transcript: first } }],
            });
            this.onresult?.({
              resultIndex: 0,
              results: [{ isFinal: true, 0: { transcript: words } }],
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
  await page.goto("/");
  await page.getByLabel("Email").fill(randomUUID() + "@example.com");
  await page.getByLabel("Password").fill(randomUUID());
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.getByLabel("Search menu")).toBeVisible();
  const ready = await (await page.request.get("/ready")).json();
  test.skip(!ready.model, "The composer needs a configured model.");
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

test("read-aloud speaks the total and a spoken yes cannot confirm checkout", async ({
  page,
}, info) => {
  await fakeSpeech(page, "say", "yes place it");
  await signUp(page);
  await page.getByRole("button", { name: "Read replies aloud" }).click();
  const search = page.getByLabel("Search menu");
  await search.fill("Mysore Masala Dosa");
  await search.press("Enter");
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  if (info.project.name === "phone")
    await page.getByRole("button", { name: /Cart \(/ }).click();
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
  await page.getByRole("button", { name: "Speak to Genie" }).click();
  await expect(page.getByLabel("Message Genie")).toHaveValue("yes place it");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("Voice can’t approve an order. Tap Confirm to place it."),
  ).toBeVisible();
  expect(chats.n).toBe(0);
  expect(await (await page.request.get("/api/orders")).json()).toEqual([]);
  await expect(page.getByRole("button", { name: /Confirm ₹/ })).toBeEnabled();
});
