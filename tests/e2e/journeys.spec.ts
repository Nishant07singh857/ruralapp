import { expect, test, type Page } from "@playwright/test";

// Golden journeys against the REAL seeded database (prisma/seed.ts).
//
// History: these specs used to stub every API at the network layer and
// seed a fake session into localStorage. Auth moved to an httpOnly
// server cookie (swasth-token) and login became email-code/password,
// so the stubbed specs all landed on /login and failed in CI (8/12).
// The fix is not better stubs — CI now seeds the demo data and these
// specs log in for real and assert the seeded rows render. That also
// proves the backend, which the stubs never did.
//
// CI wiring (.github/workflows/ci.yml, e2e job): migrate deploy ->
// `bun prisma/seed.ts` with SEED_DEMO_PASSWORD -> build -> boot ->
// playwright with E2E_SEED_PASSWORD set to the same value.
// Local: seed a throwaway DB the same way, boot the app, then
// E2E_BASE_URL=http://127.0.0.1:3200 bun run test:e2e

const SEED_PASSWORD = process.env.E2E_SEED_PASSWORD ?? "ci-e2e-demo-password";

const PATIENT = "rahul@example.com"; // Rahul Sharma, orders ORD-100001/2
const PHARMACY = "pharmacy@carewell.in"; // Carewell, order ORD-100001
const ADMIN = "admin@swasth.in";

/** Real login through the API; the httpOnly cookie lands in the browser
 *  context, exactly like the UI login. Fails loudly if seed is missing. */
async function login(page: Page, email: string) {
  const res = await page.request.post("/api/v1/auth/login", {
    data: { email, password: SEED_PASSWORD },
  });
  expect(
    res.ok(),
    `seeded login for ${email} failed (${res.status()}) — is the DB seeded ` +
      `with SEED_DEMO_PASSWORD matching E2E_SEED_PASSWORD?`,
  ).toBeTruthy();
}

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

test.describe("golden journeys (seeded DB, real login)", () => {
  test("patient password login through the UI", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/login");
    // Email code is the default mode; password is the second radio.
    await page.getByRole("radio", { name: /password/i }).click();
    await page.getByLabel(/email/i).fill(PATIENT);
    await page.getByLabel(/^password$/i).fill(SEED_PASSWORD);
    await page.getByRole("button", { name: /^log in$/i }).click();

    // Lands in the patient app, not back on /login.
    await expect(page).toHaveURL(/\/app(\/|$)/, { timeout: 15_000 });
    await expect(page.getByText(/rahul/i).first()).toBeVisible({ timeout: 15_000 });
    expect(errors).toEqual([]);
  });

  test("medicine search -> broadcast request", async ({ page }) => {
    const errors = trackPageErrors(page);

    // Public search finds the seeded catalogue entry.
    await page.goto("/");
    await page.getByRole("searchbox", { name: /find medicine/i }).fill("Crocin");
    await page.getByRole("button", { name: /^search$/i }).first().click();
    await expect(page.getByText(/crocin advance 500/i).first()).toBeVisible({
      timeout: 15_000,
    });

    // The seeded broadcast (Augmentin 625, 2 pharmacy responses) is on
    // the patient's requests page, with the create entry point.
    await login(page, PATIENT);
    await page.goto("/app/requests");
    await expect(page.getByText(/augmentin 625/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("button", { name: /new request/i }).first(),
    ).toBeVisible();
    await expect(page.getByText(/2 response/i).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("pharmacy sees broadcast requests and orders", async ({ page }) => {
    const errors = trackPageErrors(page);
    await login(page, PHARMACY);

    await page.goto("/pharmacy/requests");
    await expect(page.getByText(/augmentin 625/i).first()).toBeVisible({ timeout: 15_000 });

    await page.goto("/pharmacy/orders");
    await expect(page.getByText(/ORD-100001/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/telma 40/i).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("patient order tracking list", async ({ page }) => {
    const errors = trackPageErrors(page);
    await login(page, PATIENT);

    await page.goto("/app/orders");
    await expect(page.getByText(/ORD-100002/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/out for delivery/i).first()).toBeVisible();
    await expect(page.getByText(/glycomet 500/i).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("lab report ready in lab orders", async ({ page }) => {
    const errors = trackPageErrors(page);
    await login(page, PATIENT);

    await page.goto("/app/lab-orders");
    await expect(page.getByText(/LAB-100001/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/report ready/i).first()).toBeVisible();
    await expect(page.getByText(/hba1c/i).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("admin payout / settlements + unit-economics view", async ({ page }) => {
    const errors = trackPageErrors(page);
    await login(page, ADMIN);

    // Unit-economics card over the seeded orders (13 in the last 30
    // days): real aggregates, not the zero-state.
    await page.goto("/admin/analytics");
    const card = page.getByTestId("unit-economics-card");
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText(/13 orders/i).first()).toBeVisible({ timeout: 15_000 });

    await page.goto("/admin/settlements");
    await expect(page.getByText(/settlements & payouts/i).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/reconciliation clean/i).first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});
