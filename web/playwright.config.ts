import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  timeout: 40000,
  workers: 1,
  use: {
    baseURL: process.env.TEST_ORIGIN ?? "http://127.0.0.1:8000",
    trace: "off",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
