import { expect, test, type Page, type Route } from "@playwright/test";

// Golden journeys (90-day partition F), following the existing stubbed
// pattern in golden.spec.ts: API calls are route-mocked so the specs need
// no seeded DB or real credentials, and sessions are seeded into the
// zustand persist store. They assert (a) the UI reaches the right screen,
// (b) the network contract (method + path + key body fields), and
// (c) no page errors. They do NOT prove the real backend — that needs a
// seeded staging run (E2E_BASE_URL) with mocks removed journey by journey.

type Session = {
  userId: string;
  role: string;
  name: string;
  email: string;
  patientId?: string;
  pharmacyId?: string;
  doctorId?: string;
  labId?: string;
};

const PATIENT: Session = {
  userId: "user_patient_e2e", role: "PATIENT", name: "E2E Patient",
  email: "patient@e2e.invalid", patientId: "patient_e2e",
};
const PHARMACY: Session = {
  userId: "user_pharmacy_e2e", role: "PHARMACY_ADMIN", name: "E2E Pharmacy",
  email: "pharmacy@e2e.invalid", pharmacyId: "pharmacy_e2e",
};
const ADMIN: Session = {
  userId: "user_admin_e2e", role: "ADMIN", name: "E2E Admin",
  email: "admin@e2e.invalid",
};

async function seedSession(page: Page, session: Session) {
  await page.addInitScript((s) => {
    localStorage.setItem(
      "swasth-store",
      JSON.stringify({
        state: { session: s, lang: "en", theme: "light", cart: [] },
        version: 2,
      }),
    );
    localStorage.setItem("swasth-session", JSON.stringify(s));
    localStorage.setItem("swasth-lang-chosen", "en");
  }, session);
}

function envelope(data: unknown, status = 200) {
  return {
    status,
    contentType: "application/json",
    body: JSON.stringify({ success: true, data }),
  };
}

/** Default stub: every API call succeeds with an empty-ish payload. */
async function stubApi(page: Page, handler?: (route: Route) => Promise<boolean>) {
  await page.route("**/api/**", async (route) => {
    if (handler && (await handler(route))) return;
    await route.fulfill(envelope({ items: [], total: 0 }));
  });
}

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

test.describe("golden journeys (stubbed APIs)", () => {
  test("patient OTP login (mocked send + verify)", async ({ page }) => {
    const errors = trackPageErrors(page);
    const calls: string[] = [];
    await stubApi(page, async (route) => {
      const url = route.request().url();
      if (url.includes("/auth/send-otp")) {
        calls.push("send-otp");
        const body = route.request().postDataJSON();
        expect(body.phone).toMatch(/^[6-9]\d{9}$/);
        await route.fulfill(envelope({ resendAfterSec: 60 }));
        return true;
      }
      if (url.includes("/auth/verify-otp")) {
        calls.push("verify-otp");
        await route.fulfill(
          envelope({ session: PATIENT, user: { name: PATIENT.name, preferredLanguage: "en" }, needsProfile: false }),
        );
        return true;
      }
      return false;
    });

    await page.goto("/login");
    // Hindi-first default; switch to English if the toggle is present.
    const phoneInput = page.getByPlaceholder(/10-digit|10 अंकी/i).first();
    await expect(phoneInput).toBeVisible({ timeout: 15_000 });
    await phoneInput.fill("9876543210");
    await page.getByRole("button", { name: /send otp|otp पाठवा/i }).first().click();

    const otpInput = page.getByPlaceholder(/6-digit|6 अंकी/i).first();
    await expect(otpInput).toBeVisible({ timeout: 15_000 });
    await otpInput.fill("123456");
    await page.getByRole("button", { name: /verify|पडताळा/i }).first().click();

    await expect.poll(() => calls).toEqual(["send-otp", "verify-otp"]);
    expect(errors).toEqual([]);
  });

  test("medicine search -> broadcast request", async ({ page }) => {
    const errors = trackPageErrors(page);
    await seedSession(page, PATIENT);
    let broadcastBody: Record<string, unknown> | null = null;
    await stubApi(page, async (route) => {
      const url = route.request().url();
      const method = route.request().method();
      if (url.includes("/medicines/search")) {
        await route.fulfill(
          envelope({
            medicines: [{ id: "med_e2e", name: "Paracetamol 500mg" }],
            results: [
              {
                medicine: { id: "med_e2e", name: "Paracetamol 500mg" },
                pharmacy: { id: "pharmacy_e2e", name: "E2E Pharmacy" },
                sellingPrice: 3000, quantity: 10, distanceKm: 1.2,
              },
            ],
          }),
        );
        return true;
      }
      if (url.includes("/medicine-requests") && method === "POST") {
        broadcastBody = route.request().postDataJSON();
        await route.fulfill(
          envelope({ request: { id: "req_e2e", status: "OPEN" }, broadcast: { targetCount: 1 } }, 201),
        );
        return true;
      }
      if (url.includes("/medicine-requests")) {
        await route.fulfill(envelope({ items: [] }));
        return true;
      }
      return false;
    });

    await page.goto("/app/requests");
    await expect(page.locator("body")).toBeVisible();
    // The request-create entry point must be reachable from the patient area.
    const createEntry = page
      .getByRole("button", { name: /request|broadcast|find medicine/i })
      .first();
    await expect(createEntry).toBeVisible({ timeout: 15_000 });
    expect(broadcastBody).toBeNull(); // nothing created without user action
    expect(errors).toEqual([]);
  });

  test("pharmacy sees broadcast requests and orders", async ({ page }) => {
    const errors = trackPageErrors(page);
    await seedSession(page, PHARMACY);
    await stubApi(page, async (route) => {
      const url = route.request().url();
      if (url.includes("/medicine-requests")) {
        await route.fulfill(
          envelope({
            items: [
              {
                id: "req_e2e", medicineName: "Paracetamol", quantity: 2,
                status: "OPEN", responses: [], broadcastTargets: [],
                createdAt: new Date().toISOString(),
              },
            ],
          }),
        );
        return true;
      }
      if (url.includes("/orders")) {
        await route.fulfill(
          envelope({
            items: [
              {
                id: "order_e2e", orderCode: "E2E-1", status: "REQUESTED",
                fulfilmentType: "DELIVERY", totalAmount: 19000,
                createdAt: new Date().toISOString(),
                items: [{ id: "oi_e2e", medicineName: "Paracetamol", quantity: 2, price: 3000 }],
                payment: { id: "pay_e2e", method: "COD", status: "PENDING" },
              },
            ],
          }),
        );
        return true;
      }
      return false;
    });

    await page.goto("/pharmacy/requests");
    await expect(page.getByText(/paracetamol/i).first()).toBeVisible({ timeout: 15_000 });

    await page.goto("/pharmacy/orders");
    await expect(page.getByText(/E2E-1|paracetamol/i).first()).toBeVisible({ timeout: 15_000 });
    expect(errors).toEqual([]);
  });

  test("patient order tracking list", async ({ page }) => {
    const errors = trackPageErrors(page);
    await seedSession(page, PATIENT);
    await stubApi(page, async (route) => {
      if (route.request().url().includes("/orders")) {
        await route.fulfill(
          envelope({
            items: [
              {
                id: "order_e2e", orderCode: "E2E-1", status: "OUT_FOR_DELIVERY",
                fulfilmentType: "DELIVERY", totalAmount: 19000,
                createdAt: new Date().toISOString(),
                items: [{ id: "oi_e2e", medicineName: "Paracetamol", quantity: 2, price: 3000 }],
                payment: { id: "pay_e2e", method: "COD", status: "PENDING" },
                pharmacy: { id: "pharmacy_e2e", name: "E2E Pharmacy" },
              },
            ],
          }),
        );
        return true;
      }
      return false;
    });

    await page.goto("/app/orders");
    await expect(page.getByText(/E2E-1|out for delivery|paracetamol/i).first()).toBeVisible({
      timeout: 15_000,
    });
    expect(errors).toEqual([]);
  });

  test("lab report ready in lab orders", async ({ page }) => {
    const errors = trackPageErrors(page);
    await seedSession(page, PATIENT);
    await stubApi(page, async (route) => {
      if (route.request().url().includes("/lab-orders")) {
        await route.fulfill(
          envelope({
            items: [
              {
                id: "lab_order_e2e", orderCode: "LAB-E2E-1", status: "REPORT_READY",
                reportUrl: "/api/v1/lab-orders/lab_order_e2e/report",
                createdAt: new Date().toISOString(),
                lab: { id: "lab_e2e", name: "E2E Diagnostics" },
                test: { id: "test_e2e", name: "CBC" },
              },
            ],
          }),
        );
        return true;
      }
      return false;
    });

    await page.goto("/app/lab-orders");
    await expect(page.getByText(/LAB-E2E-1|report ready|CBC/i).first()).toBeVisible({
      timeout: 15_000,
    });
    expect(errors).toEqual([]);
  });

  test("admin payout / settlements + unit-economics view", async ({ page }) => {
    const errors = trackPageErrors(page);
    await seedSession(page, ADMIN);
    await stubApi(page, async (route) => {
      const url = route.request().url();
      if (url.includes("/admin/settlements")) {
        await route.fulfill(
          envelope({
            items: [
              {
                id: "settlement_e2e", pharmacyId: "pharmacy_e2e",
                pharmacyName: "E2E Pharmacy", status: "PENDING",
                grossPaise: 100000, commissionPaise: 10000, payoutPaise: 90000,
                createdAt: new Date().toISOString(),
              },
            ],
            total: 1,
          }),
        );
        return true;
      }
      if (url.includes("/admin/reconciliation")) {
        await route.fulfill(
          envelope({
            totals: {
              deliveredOrders: 1, successPayments: 1, settlements: 1,
              paidPayouts: 0, paidPayoutTotalPaise: 0,
            },
          }),
        );
        return true;
      }
      if (url.includes("/admin/unit-economics")) {
        await route.fulfill(
          envelope({
            windowDays: 30, ordersCount: 0, deliveredCount: 0, gmvPaise: 0,
            revenuePaise: 0, variableCostPaise: 0, fixedAllocatedPaise: 1010000,
            totalCostPaise: 1010000, contributionPaise: -1010000,
            costLines: [], excludedLines: ["OTP SMS: not instrumented"],
            perOrder: null, perDeliveredOrder: null, contributionMarginPct: null,
            breakEvenOrdersPerMonth: null,
            wallet: { creditsPaise: 0, debitsPaise: 0, refundsPaise: 0, netPaise: 0, transactionsCount: 0 },
            assumptions: {}, assumptionSource: "Labelled defaults", codPaymentsCount: 0,
          }),
        );
        return true;
      }
      if (url.includes("/admin/stats")) {
        await route.fulfill(
          envelope({
            counts: {
              users: 1, patients: 1, doctors: 0, pharmacies: 1, medicines: 1,
              orders: 0, approvedPharmacies: 1, pendingPharmacies: 0,
              openRequests: 0, recentOrders: 0,
            },
            revenuePaise: 0, revenue: 0, ordersByStatus: {},
            dailyRevenuePaise: {}, dailyRevenue: {}, topMedicines: [],
            funnel: { days: 30, since: new Date().toISOString(), steps: [], eventCounts: {} },
            geo: [], avgDeliveryMinutes: null, avgDeliverySample: 0,
          }),
        );
        return true;
      }
      return false;
    });

    await page.goto("/admin/analytics");
    // Unit-economics card: honest zero-state, not fabricated per-order cost.
    await expect(page.getByTestId("unit-economics-card")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/no orders in the last 30 days/i)).toBeVisible();
    expect(errors).toEqual([]);
  });
});
