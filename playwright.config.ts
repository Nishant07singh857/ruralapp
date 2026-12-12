import { defineConfig, devices } from "@playwright/test";

// Golden-path e2e. Point E2E_BASE_URL at a running app (local dev,
// preview, or staging). The webServer block below is intentionally
// commented out: CI/local runs differ in how the app + DB are seeded,
// and a wrong auto-start hides real failures. Uncomment for local use
// once a seeded test DB exists.
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // webServer: {
  //   command: "bun run dev",
  //   url: "http://localhost:3000",
  //   reuseExistingServer: !process.env.CI,
  //   timeout: 120_000,
  // },
});
