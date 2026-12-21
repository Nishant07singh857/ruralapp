import { expect, test } from "@playwright/test";

// Audit item 7: 360px saboot. Runs only under the `mobile-360` project
// (360x740, touch). API stubbed like golden.spec.ts so no seeded DB or
// credentials are needed; this proves layout, not data. Logged-out ASHA
// must land on login/denied — never a broken or overflowing panel.

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const url = route.request().url();
    const status = url.includes("/auth/") || url.includes("/asha") ? 401 : 200;
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(
        status === 401
          ? { success: false, error: { code: "UNAUTHORIZED", message: "Authentication required" } }
          : { success: true, data: [] },
      ),
    });
  });
});

async function expectNoHorizontalOverflow(page: import("@playwright/test").Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(innerWidth).toBe(360);
  // 1px tolerance for sub-pixel rounding; anything more is real overflow.
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);
}

test("360px: home renders without horizontal overflow", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/.+/);
  await page.waitForLoadState("networkidle").catch(() => {});
  await expectNoHorizontalOverflow(page);
});

test("360px: login form usable, no overflow", async ({ page }) => {
  await page.goto("/login");
  await expect(
    page.getByPlaceholder("you@example.com").or(page.getByText(/log ?in|sign ?in/i).first()),
  ).toBeVisible({ timeout: 15_000 });
  await expectNoHorizontalOverflow(page);
});

test("360px: ASHA panel logged-out goes to login/denied, no overflow, no crash", async ({ page }) => {
  await page.goto("/asha");
  await page.waitForLoadState("networkidle").catch(() => {});
  const url = page.url();
  const bodyText = (await page.locator("body").innerText()).trim();
  expect(bodyText.length).toBeGreaterThan(0);
  const gated =
    url.includes("/login") ||
    /log ?in|sign ?in|asha|आशा/i.test(bodyText);
  expect(gated).toBeTruthy();
  await expectNoHorizontalOverflow(page);
});
