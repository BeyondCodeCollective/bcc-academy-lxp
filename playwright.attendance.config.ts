import { defineConfig } from "@playwright/test";

// Separate local-only suite; the app and fake database are started explicitly
// in an isolated checkout without .env files (tests/attendance/README.md).
export default defineConfig({
  testDir: "./tests/attendance",
  testMatch: "attendance-browser.spec.ts",
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL: "http://localhost:3110",
    headless: true,
    channel: "chrome",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { viewport: { width: 390, height: 844 } } },
  ],
  reporter: "list",
});
