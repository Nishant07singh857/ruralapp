import { defineConfig, devices } from "@playwright/test";

// Golden-path e2e against a SEEDED database (prisma/seed.ts with
// SEED_DEMO_PASSWORD; specs read E2E_SEED_PASSWORD). Point
// E2E_BASE_URL at a running app backed by that DB — CI does
// migrate -> seed -> build -> boot -> this suite. The webServer block
// below stays commented out: a wrong auto-start hides real failures.
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: /mobile-360-smoke\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    // Audit item 7: small-Android proof. 360px is the narrowest common
    // viewport in the target villages; ASHA/auth smoke runs here.
    {
      name: "mobile-360",
      testMatch: /mobile-360-smoke\.spec\.ts/,
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 360, height: 740 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  // webServer: {
  //   command: "bun run dev",
  //   url: "http://localhost:3000",
  //   reuseExistingServer: !process.env.CI,
  //   timeout: 120_000,
  // },
});
