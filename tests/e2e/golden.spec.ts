import { expect, test } from "@playwright/test";

// Golden-path skeleton. API calls are stubbed with route mocks so the
// spec needs no seeded DB or real credentials; it verifies the shell
// renders and the key entry points are reachable. Deepen once a seeded
// test environment exists (real login -> search -> COD checkout).

test.beforeEach(async ({ page }) => {
  // Stub API so the SPA shell renders deterministically offline.
  await page.route("**/api/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, data: [] }),
    });
  });
});

test("home / login page loads", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/.+/);
  // Login entry point or login form is visible.
  await expect(
    page.getByPlaceholder("you@example.com").or(page.getByText(/log ?in|sign ?in/i).first()),
  ).toBeVisible({ timeout: 15_000 });
});

test("medicine search is visible", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByPlaceholder(/search by name, salt, brand/i),
  ).toBeVisible({ timeout: 15_000 });
});

test("COD checkout path (stubbed)", async ({ page }) => {
  // TODO(foundation): drive real flow against seeded test DB —
  // login as patient, add medicine to cart, choose Cash on Delivery,
  // place order, assert confirmation. Until then this asserts the app
  // shell loads with checkout APIs mocked and no page errors occur.
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/api/**/orders**", async (route) => {
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, data: { id: "order_test", paymentMethod: "COD", status: "PLACED" } }),
    });
  });
  await page.goto("/");
  await expect(page.locator("body")).toBeVisible();
  expect(errors).toEqual([]);
});
