import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end configuration for the moderation evidence run.
 *
 * The suite needs a real Supabase project with migrations 018–021 applied and two
 * accounts (a staff account with TOTP enrolled, and a student account). It is not
 * part of `npm test` and is not run in CI unless the four variables below exist,
 * because a green run without a database would be meaningless.
 */
const baseURL = process.env.CC_BASE_URL ?? "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: "docs/evidence/playwright-report", open: "never" }]],
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure", video: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.CC_BASE_URL
    ? undefined
    : { command: "npm run build && npm run start", url: baseURL, reuseExistingServer: true, timeout: 300_000 },
});
