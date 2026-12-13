import { defineConfig, devices } from "@playwright/test";
import { API_PORT, API_URL, DATABASE_URL, WEB_PORT, WEB_URL } from "./harness/env";

export default defineConfig({
  testDir: "tests",
  globalSetup: "./harness/global-setup.ts",
  // One test at a time. Every test makes its own accounts, so the data never
  // collides, but the rate-limit tests switch the limits of the whole API.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { outputFolder: "results/html", open: "never" }]],
  outputDir: "results/artifacts",
  use: {
    baseURL: WEB_URL,
    locale: "en-GB",
    timezoneId: "Europe/Amsterdam",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // The journeys a person makes on a phone, at a phone's width.
    { name: "phone", use: { ...devices["Pixel 7"] }, grep: /@phone/ },
  ],
  webServer: [
    {
      name: "api",
      // The test build of the API: same router as production, fresh database,
      // captured email. See apps/api/cmd/e2e-server.
      command: "go build -o ../../e2e/.cache/e2e-server ./cmd/e2e-server && exec ../../e2e/.cache/e2e-server",
      cwd: "../apps/api",
      env: {
        APP_ENV: "development",
        PORT: String(API_PORT),
        DATABASE_URL,
        BASE_URL: API_URL,
        CORS_ORIGINS: WEB_URL,
        WEB_URL,
      },
      url: `${API_URL}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: "pipe",
    },
    {
      name: "web",
      command: "node harness/web.mjs",
      env: { PORT: String(WEB_PORT), API_URL },
      url: `${WEB_URL}/`,
      reuseExistingServer: false,
      timeout: 300_000,
      stdout: "pipe",
    },
  ],
});
