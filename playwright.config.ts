import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { E2E_FIXTURE } from "./tests/e2e/constants";

/**
 * End-to-end tests run against the production build in fixture mode (synthetic data, no Google access).
 * Runs the same standalone server.js that the Docker image runs. Run `npm run build` first. Set PW_CHANNEL=chrome (or msedge) to use an installed browser instead of
 * Playwright's bundled Chromium (`npx playwright install chromium`).
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);
const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: "tests/e2e",
  // One shared server whose fixture file is edited by the live-update test → keep tests serial.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel, viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"], channel }, grep: /@mobile/ },
  ],
  webServer: {
    command: `npx tsx scripts/make-fixture.ts ${E2E_FIXTURE} && node scripts/prepare-standalone.mjs && node .next/standalone/server.js`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      PORT: String(PORT),
      SHEETS_SOURCE: "fixture",
      // server.js changes its working directory, so pass an absolute path.
      FIXTURE_PATH: path.resolve(E2E_FIXTURE),
      SYNC_INTERVAL_SECONDS: "2",
      STALE_AFTER_SECONDS: "60",
    },
  },
});
