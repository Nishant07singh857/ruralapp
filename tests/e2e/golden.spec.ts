import { expect, test } from "@playwright/test";

// Golden-path smoke against the real app + seeded DB (CI seeds via
// prisma/seed.ts before booting; see journeys.spec.ts header). No API
// stubs: the shell, catalogue search and a seeded patient session are
// exercised end to end.

const SEED_PASSWORD = process.env.E2E_SEED_PASSWORD ?? "ci-e2e-demo-password";

test("home / login page loads", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/.+/);
  // Login entry point in the header (exact name: the page also has
  // other "log in" text, which is what strict mode tripped on).
  await expect(page.getByRole("link", { name: "Login", exact: true })).toBeVisible({
    timeout: 15_000,
  });
});

test("medicine search is visible", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("searchbox", { name: /find medicine/i })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByPlaceholder(/search medicine/i)).toBeVisible();
});

test("seeded patient session reaches orders", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  const res = await page.request.post("/api/v1/auth/login", {
    data: { email: "rahul@example.com", password: SEED_PASSWORD },
  });
  expect(
    res.ok(),
    `seeded login failed (${res.status()}) — DB seeded with matching SEED_DEMO_PASSWORD?`,
  ).toBeTruthy();

  await page.goto("/app/orders");
  await expect(page.getByText(/ORD-100002/).first()).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});
