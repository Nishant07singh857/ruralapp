import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computePartnerSettlement,
  generatePartnerSettlement,
  approveAndPayPartnerSettlement,
  resolvePartnerCommissionRateBps,
  buildPartnerSettlementLedgerEntries,
} from "@/lib/partner-settlement";
import { weeklyCycleFor } from "@/lib/settlement";
import {
  onboardPayoutAccount,
  validatePayoutAccount,
  PayoutOnboardingError,
} from "@/lib/payout-onboarding";
import { PayoutNotConfigured } from "@/lib/payments/razorpayx";
import { apiRatePolicy } from "@/lib/api-rate-policy";
import {
  consumeOtpSmsDailyCap,
  DailyCapExceededError,
  istDayWindow,
} from "@/lib/otp-cost-cap";
import { pdfActiveContentFeatures, scanUpload } from "@/lib/upload-scan";
import { validateAndSanitiseUpload } from "@/lib/upload-validation";
import { redactForLog, scrubLogString, maskEmailForLog } from "@/lib/logger";
import {
  checkoutFeesFromEnv,
  deliveryFeeForOrderPaise,
  checkoutGstPaise,
} from "@/lib/checkout-fees";
import { buildCheckoutPlan } from "@/lib/checkout-plan";
import { requireFeature } from "@/lib/plans";

// P1 Batch C backend: partner settlement, payout onboarding, GET rate
// policy, OTP daily caps, upload scan, log redaction, checkout fees,
// Pro gating. Mock DB/vendor only — no live keys, no real money.

const savedEnv = { ...process.env };
afterEach(() => {
  process.env = { ...savedEnv };
  vi.unstubAllGlobals();
});

// ---------- Partner settlement: pure ----------

describe("partner commission precedence", () => {
  const rules = [
    { scope: "DOCTOR_DEFAULT", rateBps: 1500 },
    { scope: "DOCTOR", doctorId: "doc1", rateBps: 800 },
    { scope: "LAB_DEFAULT", rateBps: 1200 },
  ];
  it("per-partner beats type default beats env", () => {
    expect(
      resolvePartnerCommissionRateBps(rules, { partnerType: "DOCTOR", partnerId: "doc1" }),
    ).toEqual({ rateBps: 800, source: "PARTNER" });
    expect(
      resolvePartnerCommissionRateBps(rules, { partnerType: "DOCTOR", partnerId: "doc2" }),
    ).toEqual({ rateBps: 1500, source: "PARTNER_TYPE_DEFAULT" });
    expect(
      resolvePartnerCommissionRateBps([], {
        partnerType: "LAB",
        partnerId: "lab1",
        defaultBps: 1000,
      }),
    ).toEqual({ rateBps: 1000, source: "ENV_DEFAULT" });
  });
});

describe("computePartnerSettlement", () => {
  it("commission + GST + TDS math, balanced ledger", () => {
    const computed = computePartnerSettlement({
      partnerType: "DOCTOR",
      partnerId: "doc1",
      items: [
        { sourceId: "a1", grossPaise: 50000n },
        { sourceId: "a2", grossPaise: 30000n },
      ],
      config: { defaultCommissionBps: 1000, gstOnCommissionBps: 1800, tdsBps: 10 },
    });
    expect(computed.grossPaise).toBe(80000n);
    expect(computed.commissionPaise).toBe(8000n);
    expect(computed.gstOnCommissionPaise).toBe(1440n);
    expect(computed.tdsPaise).toBe(80n);
    expect(computed.netPayablePaise).toBe(80000n - 8000n - 1440n - 80n);
    const entries = buildPartnerSettlementLedgerEntries(computed, "s1");
    const debit = entries.filter((e) => e.direction === "DEBIT").reduce((s, e) => s + e.amountPaise, 0n);
    const credit = entries.filter((e) => e.direction === "CREDIT").reduce((s, e) => s + e.amountPaise, 0n);
    expect(debit).toBe(credit);
  });
});

// ---------- Partner settlement: DB flow with in-memory fake ----------

function fakePartnerDb() {
  const state: any = {
    doctor: { id: "doc1", razorpayxFundAccountId: "fa_1", verificationStatus: "APPROVED", payoutAccountType: "BANK", payoutOnboardedBy: null, payoutOnboardedAt: null },
    appointments: [
      { id: "a1", fee: 50000n },
      { id: "a2", fee: 30000n },
    ],
    settlements: [] as any[],
    lines: [] as any[],
    payouts: [] as any[],
    ledger: [] as any[],
  };
  const db: any = {
    doctor: { findUnique: async () => state.doctor },
    lab: { findUnique: async () => null },
    commissionRule: { findMany: async () => [] },
    appointment: { findMany: async () => state.appointments },
    labOrder: { findMany: async () => [] },
    partnerSettlement: {
      findFirst: async ({ where }: any) =>
        state.settlements.find(
          (s: any) => s.doctorId === where.doctorId && s.cycleKey === where.cycleKey,
        ) ?? null,
      findUnique: async ({ where }: any) =>
        state.settlements.find((s: any) => s.id === where.id) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `ps${state.settlements.length + 1}`, ...data };
        state.settlements.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = state.settlements.find((s: any) => s.id === where.id);
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: any) => {
        const row = state.settlements.find((x: any) => x.id === where.id);
        if (!row) return { count: 0 };
        const want = where.status;
        const okStatus =
          want === undefined ||
          (typeof want === "string" ? row.status === want : want.in?.includes(row.status));
        if (!okStatus) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    partnerSettlementLine: {
      createMany: async ({ data }: any) => {
        state.lines.push(...data);
        return { count: data.length };
      },
    },
    partnerPayout: {
      findUnique: async ({ where }: any) =>
        state.payouts.find(
          (p: any) =>
            (where.id !== undefined && p.id === where.id) ||
            (where.settlementId !== undefined && p.settlementId === where.settlementId),
        ) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `pp${state.payouts.length + 1}`, ...data };
        state.payouts.push(row);
        return row;
      },
      updateMany: async ({ where, data }: any) => {
        const row = state.payouts.find((x: any) => x.id === where.id);
        if (!row) return { count: 0 };
        const want = where.status;
        const okStatus =
          want === undefined ||
          (typeof want === "string" ? row.status === want : want.in?.includes(row.status));
        if (!okStatus) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
      upsert: async ({ where, create, update }: any) => {
        const existing = state.payouts.find((p: any) => p.settlementId === where.settlementId);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = { id: `pp${state.payouts.length + 1}`, ...create };
        state.payouts.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = state.payouts.find((p: any) => p.id === where.id);
        Object.assign(row, data);
        return row;
      },
    },
    partnerPayoutLedgerEntry: {
      createMany: async ({ data }: any) => {
        state.ledger.push(...data);
        return { count: data.length };
      },
      findMany: async ({ where }: any) =>
        state.ledger.filter((e: any) => e.payoutId === where.payoutId),
    },
    $transaction: async (fn: any) => fn(db),
  };
  return { db, state };
}

describe("partner settlement DB flow (mock)", () => {
  it("generates idempotently, approves and pays via mock provider", async () => {
    const { db, state } = fakePartnerDb();
    const cycle = weeklyCycleFor(new Date("2026-12-07T10:00:00Z"));
    const first = await generatePartnerSettlement(
      { partnerType: "DOCTOR", partnerId: "doc1", cycle, actorId: "admin1" },
      db,
    );
    expect(first.created).toBe(true);
    expect(first.settlement.itemCount).toBe(2);
    expect(first.settlement.netPayablePaise).toBeGreaterThan(0n);
    const again = await generatePartnerSettlement(
      { partnerType: "DOCTOR", partnerId: "doc1", cycle, actorId: "admin1" },
      db,
    );
    expect(again.created).toBe(false);
    expect(state.settlements).toHaveLength(1);
    expect(state.lines).toHaveLength(2);

    const createPayout = vi.fn(async () => ({ id: "pout_1", status: "processed" }));
    const { settlement, payout } = await approveAndPayPartnerSettlement(
      { settlementId: first.settlement.id, actorId: "admin2" },
      { db, createPayout },
    );
    expect(createPayout).toHaveBeenCalledWith(
      expect.objectContaining({
        fundAccountId: "fa_1",
        idempotencyKey: `partner-payout:${first.settlement.id}`,
      }),
    );
    expect(settlement.status).toBe("PAID");
    expect(payout.status).toBe("PAID");
    // Ledger: settlement entries + payout debit pair, all balanced overall
    const debit = state.ledger.filter((e: any) => e.direction === "DEBIT").reduce((s: bigint, e: any) => s + BigInt(e.amountPaise), 0n);
    const credit = state.ledger.filter((e: any) => e.direction === "CREDIT").reduce((s: bigint, e: any) => s + BigInt(e.amountPaise), 0n);
    expect(debit).toBe(credit);
  });

  it("fails closed without a fund account — no provider call, payout FAILED", async () => {
    const { db, state } = fakePartnerDb();
    state.doctor.razorpayxFundAccountId = null;
    const cycle = weeklyCycleFor(new Date("2026-12-07T10:00:00Z"));
    const { settlement } = await generatePartnerSettlement(
      { partnerType: "DOCTOR", partnerId: "doc1", cycle },
      db,
    );
    const createPayout = vi.fn(async () => ({ id: "pout_x", status: "processed" }));
    await expect(
      approveAndPayPartnerSettlement(
        { settlementId: settlement.id, actorId: "admin2" },
        { db, createPayout },
      ),
    ).rejects.toMatchObject({ code: "PAYOUT_FAILED" });
    expect(createPayout).not.toHaveBeenCalled();
    expect(state.settlements[0].status).toBe("APPROVED");
    expect(state.payouts[0].status).toBe("FAILED");
  });

  it("provider terminal failure reverses the ledger debit", async () => {
    const { db, state } = fakePartnerDb();
    const cycle = weeklyCycleFor(new Date("2026-12-07T10:00:00Z"));
    const { settlement } = await generatePartnerSettlement(
      { partnerType: "DOCTOR", partnerId: "doc1", cycle },
      db,
    );
    // First attempt processing (debit written), retry rejected (reversal)
    await approveAndPayPartnerSettlement(
      { settlementId: settlement.id, actorId: "admin2" },
      { db, createPayout: async () => ({ id: "pout_2", status: "processing" }) },
    );
    await expect(
      approveAndPayPartnerSettlement(
        { settlementId: settlement.id, actorId: "admin2" },
        { db, createPayout: async () => ({ id: "pout_2", status: "rejected" }) },
      ),
    ).rejects.toMatchObject({ code: "PAYOUT_FAILED" });
    const payableNet = state.ledger
      .filter((e: any) => e.account === "PARTNER_PAYABLE" && e.payoutId)
      .reduce(
        (s: bigint, e: any) => s + (e.direction === "DEBIT" ? BigInt(e.amountPaise) : -BigInt(e.amountPaise)),
        0n,
      );
    expect(payableNet).toBe(0n);
    expect(state.payouts[0].status).toBe("FAILED");
  });
});

// ---------- Payout onboarding ----------

describe("payout onboarding", () => {
  it("validates IFSC/account/VPA and masks", () => {
    expect(
      validatePayoutAccount({
        accountHolderName: "City Lab",
        bank: { accountNumber: "123456789012", ifsc: "hdfc0000053" },
      }),
    ).toMatchObject({ accountType: "BANK", masked: "****9012", ifsc: "HDFC0000053" });
    expect(validatePayoutAccount({ accountHolderName: "City Lab", vpa: "citylab@okhdfc" })).toMatchObject({
      accountType: "VPA",
      masked: "ci***@okhdfc",
    });
    expect(() =>
      validatePayoutAccount({
        accountHolderName: "City Lab",
        bank: { accountNumber: "123456789012", ifsc: "BAD" },
      }),
    ).toThrow(PayoutOnboardingError);
    expect(() =>
      validatePayoutAccount({
        accountHolderName: "City Lab",
        bank: { accountNumber: "123456789012", ifsc: "HDFC0000053" },
        vpa: "citylab@okhdfc",
      }),
    ).toThrow(PayoutOnboardingError);
  });

  function fakePartnerRowDb(row: any) {
    const updates: any[] = [];
    const delegate = {
      findUnique: async () => row,
      update: async ({ data }: any) => {
        updates.push(data);
        Object.assign(row, data);
        return row;
      },
    };
    return {
      db: { pharmacy: delegate, doctor: delegate, lab: delegate },
      updates,
      row,
    };
  }

  it("onboards via mock vendor, stores only ids + masked account", async () => {
    const { db, updates, row } = fakePartnerRowDb({
      id: "lab1",
      verificationStatus: "APPROVED",
      razorpayxContactId: null,
      razorpayxFundAccountId: null,
      payoutOnboardingStatus: "NOT_STARTED",
    });
    const createContact = vi.fn(async () => ({ id: "cont_1", name: "City Lab", active: true }));
    const createFundAccount = vi.fn(async () => ({
      id: "fa_9",
      contactId: "cont_1",
      accountType: "bank_account",
      active: true,
    }));
    const { status, created } = await onboardPayoutAccount(
      db,
      {
        partnerType: "LAB",
        partnerId: "lab1",
        account: {
          accountHolderName: "City Lab",
          bank: { accountNumber: "123456789012", ifsc: "HDFC0000053" },
        },
      },
      { createContact, createFundAccount },
    );
    expect(created).toBe(true);
    expect(status).toMatchObject({ status: "ONBOARDED", accountMasked: "****9012", hasFundAccount: true });
    expect(row.razorpayxFundAccountId).toBe("fa_9");
    // Full account number never persisted
    expect(JSON.stringify(updates)).not.toContain("123456789012");
    // Idempotent replay: no second vendor call
    const replay = await onboardPayoutAccount(
      db,
      {
        partnerType: "LAB",
        partnerId: "lab1",
        account: {
          accountHolderName: "City Lab",
          bank: { accountNumber: "123456789012", ifsc: "HDFC0000053" },
        },
      },
      { createContact, createFundAccount },
    );
    expect(replay.created).toBe(false);
    expect(createContact).toHaveBeenCalledTimes(1);
    expect(createFundAccount).toHaveBeenCalledTimes(1);
  });

  it("unconfigured vendor fails closed and leaves the row untouched", async () => {
    const { db, row } = fakePartnerRowDb({
      id: "doc1",
      verificationStatus: "APPROVED",
      razorpayxContactId: null,
      razorpayxFundAccountId: null,
      payoutOnboardingStatus: "NOT_STARTED",
    });
    await expect(
      onboardPayoutAccount(
        db,
        {
          partnerType: "DOCTOR",
          partnerId: "doc1",
          account: { accountHolderName: "Dr A", vpa: "dra@okaxis" },
        },
        {
          createContact: async () => {
            throw new PayoutNotConfigured();
          },
        },
      ),
    ).rejects.toBeInstanceOf(PayoutNotConfigured);
    expect(row.payoutOnboardingStatus).toBe("NOT_STARTED");
    expect(row.razorpayxFundAccountId).toBeNull();
  });
});

// ---------- Rate policy / OTP caps ----------

describe("apiRatePolicy", () => {
  it("GETs are limited, catalogue stricter, webhooks/SSE exempt", () => {
    expect(apiRatePolicy("GET", "/api/v1/orders")).toMatchObject({ bucket: "api-get", limit: 300 });
    expect(apiRatePolicy("GET", "/api/v1/medicines/search")).toMatchObject({
      bucket: "api-public-get",
      limit: 120,
    });
    expect(apiRatePolicy("POST", "/api/v1/orders/create")).toMatchObject({
      bucket: "api-mutation",
      limit: 120,
    });
    expect(apiRatePolicy("POST", "/api/v1/payments/webhook")).toBeNull();
    expect(apiRatePolicy("GET", "/api/v1/realtime/stream")).toBeNull();
    expect(apiRatePolicy("GET", "/api/v1/health")).toBeNull();
  });
  it("env overrides apply, garbage falls back", () => {
    process.env.API_GET_RATE_LIMIT = "42";
    expect(apiRatePolicy("GET", "/api/v1/orders")?.limit).toBe(42);
    process.env.API_GET_RATE_LIMIT = "banana";
    expect(apiRatePolicy("GET", "/api/v1/orders")?.limit).toBe(300);
  });
});

describe("OTP daily cost cap", () => {
  it("per-recipient cap blocks after the limit (IST day)", async () => {
    process.env.OTP_DAILY_LIMIT_PER_ACCOUNT = "2";
    process.env.OTP_SMS_DAILY_GLOBAL_LIMIT = "0";
    const number = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
    await consumeOtpSmsDailyCap(number);
    await consumeOtpSmsDailyCap(number);
    await expect(consumeOtpSmsDailyCap(number)).rejects.toBeInstanceOf(DailyCapExceededError);
  });
  it("IST day window rolls at IST midnight", () => {
    // 2026-12-23T19:00Z = 2026-12-24T00:30 IST
    expect(istDayWindow(new Date("2026-12-23T19:00:00Z")).dayKey).toBe("2026-12-24");
    expect(istDayWindow(new Date("2026-12-23T18:00:00Z")).dayKey).toBe("2026-12-23");
  });
});

// ---------- Upload scan ----------

describe("upload malware / active-content scan", () => {
  const cleanPdf = Buffer.from("%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n%%EOF");
  const evilPdf = Buffer.from("%PDF-1.7\n<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>\n%%EOF");
  const hexEvilPdf = Buffer.from("%PDF-1.7\n<< /Java#53cript (x) >>\n%%EOF");

  it("detects active content incl. hex-escaped names", () => {
    expect(pdfActiveContentFeatures(cleanPdf)).toEqual([]);
    expect(pdfActiveContentFeatures(evilPdf)).toContain("/JavaScript");
    expect(pdfActiveContentFeatures(hexEvilPdf)).toContain("/JavaScript");
  });

  it("validateAndSanitiseUpload rejects active PDFs, accepts clean ones", async () => {
    const bad = await validateAndSanitiseUpload({
      buffer: evilPdf,
      fileName: "rx.pdf",
      declaredContentType: "application/pdf",
      maxBytes: 1024 * 1024,
      scanner: null,
    });
    expect(bad.ok).toBe(false);
    const good = await validateAndSanitiseUpload({
      buffer: cleanPdf,
      fileName: "rx.pdf",
      declaredContentType: "application/pdf",
      maxBytes: 1024 * 1024,
      scanner: null,
    });
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.upload.scanStatus).toBe("NOT_SCANNED");
  });

  it("infected / failed scanner rejects; required-but-unconfigured fails closed", async () => {
    const infected = await validateAndSanitiseUpload({
      buffer: cleanPdf,
      fileName: "rx.pdf",
      declaredContentType: "application/pdf",
      maxBytes: 1024 * 1024,
      scanner: { scan: async () => ({ status: "INFECTED" as const }) },
    });
    expect(infected.ok).toBe(false);
    const failed = await scanUpload({
      body: cleanPdf,
      kind: "pdf",
      contentType: "application/pdf",
      scanner: { scan: async () => ({ status: "SCAN_FAILED" as const }) },
    });
    expect(failed.status).toBe("SCAN_FAILED");
    process.env.MALWARE_SCAN_REQUIRE = "1";
    delete process.env.MALWARE_SCAN_URL;
    const required = await scanUpload({
      body: cleanPdf,
      kind: "pdf",
      contentType: "application/pdf",
    });
    expect(required.status).toBe("SCAN_FAILED");
  });
});

// ---------- Log redaction ----------

describe("log redaction (C-H09)", () => {
  it("scrubs email, phone, PAN, VPA, account numbers from strings", () => {
    const out = scrubLogString(
      "patient ramesh@example.com +91 98765 43210 PAN ABCDE1234F upi ramesh@okhdfc acct 123456789012345",
    );
    expect(out).not.toContain("ramesh@example.com");
    expect(out).not.toContain("98765");
    expect(out).not.toContain("ABCDE1234F");
    expect(out).not.toContain("ramesh@okhdfc");
    expect(out).not.toContain("123456789012345");
  });
  it("redacts PII/secret keys recursively", () => {
    const out = redactForLog({
      msg: "onboarded",
      email: "a@b.com",
      phone: "9876543210",
      accountNumber: "123456789012",
      nested: { otp: "123456", orderId: "ord_1" },
    }) as any;
    expect(out.email).toBe("[REDACTED]");
    expect(out.phone).toBe("[REDACTED]");
    expect(out.accountNumber).toBe("[REDACTED]");
    expect(out.nested.otp).toBe("[REDACTED]");
    expect(out.nested.orderId).toBe("ord_1");
    expect(maskEmailForLog("ramesh@example.com")).toBe("r***@example.com");
  });
});

// ---------- Checkout fees ----------

describe("checkout fees from config", () => {
  it("defaults match the old hardcoded fees; env overrides; garbage falls back", () => {
    delete process.env.CHECKOUT_DELIVERY_FEE_PAISE;
    expect(checkoutFeesFromEnv()).toMatchObject({
      deliveryFeePaise: 3000,
      platformFeePaise: 1000,
      gstBps: 500,
    });
    process.env.CHECKOUT_DELIVERY_FEE_PAISE = "4500";
    process.env.CHECKOUT_FREE_DELIVERY_THRESHOLD_PAISE = "49900";
    const fees = checkoutFeesFromEnv();
    expect(deliveryFeeForOrderPaise(fees, "DELIVERY", 10000n)).toBe(4500n);
    expect(deliveryFeeForOrderPaise(fees, "DELIVERY", 49900n)).toBe(0n);
    expect(deliveryFeeForOrderPaise(fees, "PICKUP", 10000n)).toBe(0n);
    process.env.CHECKOUT_DELIVERY_FEE_PAISE = "-5";
    expect(checkoutFeesFromEnv().deliveryFeePaise).toBe(3000);
  });
  it("GST rounding matches percentOfPaise at 5%", () => {
    const fees = checkoutFeesFromEnv();
    expect(checkoutGstPaise(fees, 10000n)).toBe(500n);
    expect(checkoutGstPaise(fees, 999n)).toBe(50n);
  });
  it("checkout plan honours server fees + threshold", () => {
    const plan = buildCheckoutPlan(
      [
        {
          pharmacyId: "ph1",
          items: [{ medicineName: "A", quantity: 1, pricePaise: 60000 }],
        },
      ],
      {
        fulfilmentType: "DELIVERY",
        checkoutKey: "k1",
        fees: {
          deliveryFeePaise: 4500,
          platformFeePaise: 1500,
          freeDeliveryThresholdPaise: 49900,
          gstBps: 500,
        },
      },
    );
    expect(plan.deliveryFeePaise).toBe(0);
    expect(plan.platformFeePaise).toBe(1500);
    expect(plan.totalPaise).toBe(60000 + 1500 + 3000);
  });
});

// ---------- Pro gating ----------

describe("Pro gating backend checks", () => {
  const dbWith = (subs: any[]) => ({
    subscription: { findMany: async () => subs },
  });
  it("pharmacy.analytics denied on FREE, allowed on PHARMACY_PRO", async () => {
    const denied = await requireFeature("u1", "pharmacy.analytics", { db: dbWith([]) });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.status).toBe(402);
    const allowed = await requireFeature("u1", "pharmacy.analytics", {
      db: dbWith([
        {
          plan: "PHARMACY_PRO",
          status: "ACTIVE",
          expiresAt: new Date(Date.now() + 86400_000),
        },
      ]),
    });
    expect(allowed.ok).toBe(true);
  });
  it("doctor.analytics / family_caregiver require their plans", async () => {
    expect((await requireFeature("u2", "doctor.analytics", { db: dbWith([]) })).ok).toBe(false);
    expect(
      (await requireFeature("u3", "patient.family_caregiver", { db: dbWith([]) })).ok,
    ).toBe(false);
  });
});
