import { defineConfig } from "@playwright/test";
const browserName = process.env.TEST_BROWSER ?? "chromium";
if (
  browserName !== "chromium" &&
  browserName !== "firefox" &&
  browserName !== "webkit"
)
  throw Error("Set TEST_BROWSER to chromium, firefox or webkit.");
export default defineConfig({
  testDir: "tests",
  timeout: 40000,
  workers: 1,
  use: {
    browserName,
    baseURL: process.env.TEST_ORIGIN ?? "http://127.0.0.1:8000",
    trace: "off",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
