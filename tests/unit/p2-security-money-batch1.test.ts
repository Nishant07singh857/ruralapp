import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { clientIp, trustedProxyHops } from "@/lib/client-ip";
import {
  planPayoutProviderTransition,
  planPayoutFailureTransition,
  payoutModeForAccountType,
} from "@/lib/settlement";
import {
  generatePartnerSettlement,
  approveAndPayPartnerSettlement,
  applyPartnerPayoutProviderStatus,
} from "@/lib/partner-settlement";
import { weeklyCycleFor } from "@/lib/settlement";
import {
  onboardPayoutAccount,
  payoutOnboardingCoolingOffVerdict,
} from "@/lib/payout-onboarding";
import {
  clearPerUserLocalStorage,
  clearPerUserSessionStorage,
} from "@/lib/client-session";
import { draftVisibleTo, filterDraftsForUser } from "@/lib/offline/outbox";
import {
  queueItemVisibleTo,
  filterQueueForUser,
} from "@/components/app/asha/offline-queue";
import { parseCheckoutFees } from "@/lib/checkout-fees-client";
import {
  consumeOtpEmailDailyCap,
  DailyCapExceededError,
} from "@/lib/otp-cost-cap";

// P2 specialist batch 1 (security + money): revoke-all completeness,
// logout PHI hygiene + offline-queue user binding, TRUSTED_PROXY_HOPS=0,
// partner settlement APPROVED gates / CAS payout transitions / unknown
// status no-op / VPA->UPI / onboarding maker-checker, checkout fees
// client parsing, register email-OTP daily caps. Mock DB only.

const savedEnv = { ...process.env };
afterEach(() => {
  process.env = { ...savedEnv };
  vi.unstubAllGlobals();
});

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

// ---------- (3) TRUSTED_PROXY_HOPS=0 ----------

describe("clientIp TRUSTED_PROXY_HOPS", () => {
  it("hops=0 ignores x-forwarded-for AND x-real-ip (direct exposure)", () => {
    process.env.TRUSTED_PROXY_HOPS = "0";
    expect(trustedProxyHops()).toBe(0);
    expect(
      clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.5" })),
    ).toBe("anon");
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.5" }))).toBe("anon");
  });

  it("garbage / negative falls back to 1, never trusts whole chain", () => {
    process.env.TRUSTED_PROXY_HOPS = "banana";
    expect(trustedProxyHops()).toBe(1);
    expect(
      clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.5" })),
    ).toBe("203.0.113.5");
    process.env.TRUSTED_PROXY_HOPS = "-3";
    expect(trustedProxyHops()).toBe(1);
  });
});

// ---------- (1) revoke-all completeness (wiring) ----------

describe("revoke-all wiring", () => {
  it("revoke-all route revokes refresh families + clears both cookies", () => {
    const src = read("src/app/api/v1/auth/sessions/revoke-all/route.ts");
    expect(src).toContain("revokeAllRefreshFamilies(db, session.userId)");
    expect(src).toContain("clearAuthCookieResponse(res)");
    expect(src).toContain("clearRefreshCookie(res)");
    // Families before tokenVersion bump.
    expect(src.indexOf("revokeAllRefreshFamilies")).toBeLessThan(
      src.indexOf("revokeAllSessions(dbx"),
    );
  });

  it("admin role change revokes refresh families before changing role", () => {
    const src = read("src/app/api/v1/admin/users/route.ts");
    expect(src).toContain("revokeAllRefreshFamilies(db, userId)");
    expect(src).toContain("SESSION_REVOCATION_FAILED");
    expect(src.indexOf("revokeAllRefreshFamilies(db, userId)")).toBeLessThan(
      src.indexOf("data: { role, tokenVersion"),
    );
  });
});

// ---------- (2) logout PHI hygiene + queue binding ----------

function fakeStorage(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  } as unknown as Storage & { map: Map<string, string> };
}

describe("logout storage hygiene", () => {
  it("clears sessionStorage PHI keys, keeps non-PHI reload guard", () => {
    const storage = fakeStorage({
      "swasth-asha-member-ctx": "{}",
      "swasth-asha-referral-draft": "{}",
      "swasth-request-draft": "{}",
      "swasth-pending-voice": "{}",
      "swasth-voice-autostart": "1",
      "swasth-forgot-email": "a@b.in",
      "support-draft-t1": "reply",
      "swasth-forecast-ph1": "{}",
      "swasth-role-voice:u1:ADMIN": "1",
      "swasth-reload-guard": "123",
    });
    clearPerUserSessionStorage(storage);
    expect([...storage.map.keys()]).toEqual(["swasth-reload-guard"]);
  });

  it("clears localStorage Rx draft + delivery address on logout", () => {
    const storage = fakeStorage({
      "swasth-rx-draft": "{}",
      "swasth-delivery": "{}",
      "swasth-session": "{}",
      "swasth-store": "{}",
    });
    clearPerUserLocalStorage(storage);
    expect([...storage.map.keys()]).toEqual(["swasth-store"]);
  });

  it("outbox drafts are owner-bound; legacy unbound match nobody", () => {
    const drafts = [
      { ownerUserId: "u1" },
      { ownerUserId: "u2" },
      { ownerUserId: null },
      {},
    ];
    expect(filterDraftsForUser(drafts, "u1")).toEqual([{ ownerUserId: "u1" }]);
    expect(filterDraftsForUser(drafts, null)).toEqual([]);
    expect(draftVisibleTo({ ownerUserId: null }, "u1")).toBe(false);
  });

  it("ASHA queue items are owner-bound; legacy unbound match nobody", () => {
    const items = [{ ownerUserId: "asha1" }, { ownerUserId: "asha2" }, {}];
    expect(filterQueueForUser(items, "asha2")).toEqual([
      { ownerUserId: "asha2" },
    ]);
    expect(queueItemVisibleTo({}, "asha1")).toBe(false);
    expect(filterQueueForUser(items, null)).toEqual([]);
  });
});

// ---------- (4) payout transition state machine ----------

describe("planPayoutProviderTransition", () => {
  it("unknown provider status is a strict no-op from every state", () => {
    for (const current of ["PENDING", "PROCESSING", "PAID", "FAILED"]) {
      expect(planPayoutProviderTransition(current, "some-new-status")).toEqual({
        action: "noop",
        outcome: "UNKNOWN",
      });
    }
  });

  it("PAID never downgrades; only reversed claws it back", () => {
    expect(planPayoutProviderTransition("PAID", "processing")).toEqual({
      action: "noop",
      outcome: "PAID",
    });
    expect(planPayoutProviderTransition("PAID", "failed")).toEqual({
      action: "noop",
      outcome: "UNKNOWN",
    });
    expect(planPayoutProviderTransition("PAID", "reversed")).toMatchObject({
      action: "apply",
      toStatus: "REVERSED",
      ledger: "reverse",
      settlementTo: "APPROVED",
    });
  });

  it("FAILED/REVERSED never resurrect on processed/processing", () => {
    expect(planPayoutProviderTransition("FAILED", "processed")).toEqual({
      action: "noop",
      outcome: "UNKNOWN",
    });
    expect(planPayoutProviderTransition("REVERSED", "processing")).toEqual({
      action: "noop",
      outcome: "UNKNOWN",
    });
    expect(planPayoutProviderTransition("FAILED", "rejected")).toEqual({
      action: "noop",
      outcome: "FAILED",
    });
  });

  it("direct failure recording obeys the same terminal rules", () => {
    expect(planPayoutFailureTransition("PAID", "FAILED").action).toBe("noop");
    expect(planPayoutFailureTransition("PROCESSING", "FAILED")).toMatchObject({
      action: "apply",
      toStatus: "FAILED",
    });
  });

  it("VPA fund accounts pay over UPI, bank over IMPS", () => {
    expect(payoutModeForAccountType("VPA")).toBe("UPI");
    expect(payoutModeForAccountType("vpa")).toBe("UPI");
    expect(payoutModeForAccountType("BANK")).toBe("IMPS");
    expect(payoutModeForAccountType(null)).toBe("IMPS");
  });
});

// ---------- (4) partner settlement DB flow (mock) ----------

function casDelegate(rows: any[]) {
  return {
    findFirst: async ({ where }: any) =>
      rows.find(
        (r) =>
          (where.doctorId === undefined || r.doctorId === where.doctorId) &&
          (where.cycleKey === undefined || r.cycleKey === where.cycleKey),
      ) ?? null,
    findUnique: async ({ where }: any) =>
      rows.find(
        (r) =>
          (where.id !== undefined && r.id === where.id) ||
          (where.settlementId !== undefined &&
            r.settlementId === where.settlementId),
      ) ?? null,
    create: async ({ data }: any) => {
      const row = { id: `row${rows.length + 1}`, ...data };
      rows.push(row);
      return row;
    },
    createMany: async ({ data }: any) => {
      rows.push(...data);
      return { count: data.length };
    },
    findMany: async ({ where }: any) =>
      rows.filter(
        (r) => where?.payoutId === undefined || r.payoutId === where.payoutId,
      ),
    updateMany: async ({ where, data }: any) => {
      const row = rows.find((r) => r.id === where.id);
      if (!row) return { count: 0 };
      const want = where.status;
      const okStatus =
        want === undefined ||
        (typeof want === "string"
          ? row.status === want
          : want.in?.includes(row.status));
      if (!okStatus) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
  };
}

function fakePartnerDb(doctorOverrides: Record<string, unknown> = {}) {
  const state: any = {
    doctor: {
      id: "doc1",
      verificationStatus: "APPROVED",
      razorpayxFundAccountId: "fa_1",
      payoutAccountType: "BANK",
      payoutOnboardedBy: null,
      payoutOnboardedAt: null,
      ...doctorOverrides,
    },
    settlements: [] as any[],
    lines: [] as any[],
    payouts: [] as any[],
    ledger: [] as any[],
  };
  const db: any = {
    doctor: { findUnique: async () => state.doctor },
    lab: { findUnique: async () => null },
    commissionRule: { findMany: async () => [] },
    appointment: { findMany: async () => [{ id: "a1", fee: 50000n }] },
    labOrder: { findMany: async () => [] },
    partnerSettlement: casDelegate(state.settlements),
    partnerSettlementLine: casDelegate(state.lines),
    partnerPayout: casDelegate(state.payouts),
    partnerPayoutLedgerEntry: casDelegate(state.ledger),
    $transaction: async (fn: any) => fn(db),
  };
  return { db, state };
}

const cycle = weeklyCycleFor(new Date("2026-12-07T10:00:00Z"));

describe("partner settlement APPROVED gates", () => {
  it("single generate refuses a non-APPROVED partner", async () => {
    const { db, state } = fakePartnerDb({ verificationStatus: "PENDING" });
    await expect(
      generatePartnerSettlement(
        { partnerType: "DOCTOR", partnerId: "doc1", cycle },
        db,
      ),
    ).rejects.toMatchObject({ code: "PARTNER_NOT_APPROVED" });
    expect(state.settlements).toHaveLength(0);
  });

  it("approve refuses when partner was unverified after generation", async () => {
    const { db, state } = fakePartnerDb();
    const { settlement } = await generatePartnerSettlement(
      { partnerType: "DOCTOR", partnerId: "doc1", cycle },
      db,
    );
    state.doctor.verificationStatus = "REJECTED";
    const createPayout = vi.fn(async () => ({ id: "p1", status: "processed" }));
    await expect(
      approveAndPayPartnerSettlement(
        { settlementId: settlement.id, actorId: "admin2" },
        { db, createPayout },
      ),
    ).rejects.toMatchObject({ code: "PARTNER_NOT_APPROVED" });
    expect(createPayout).not.toHaveBeenCalled();
    expect(state.settlements[0].status).toBe("DRAFT");
    expect(state.payouts).toHaveLength(0);
  });

  it("onboarding refuses a non-APPROVED partner, no vendor call", async () => {
    const row: any = {
      id: "lab1",
      verificationStatus: "PENDING",
      razorpayxContactId: null,
      razorpayxFundAccountId: null,
    };
    const delegate = {
      findUnique: async () => row,
      update: async ({ data }: any) => Object.assign(row, data),
    };
    const createContact = vi.fn(async () => ({ id: "c1", name: "x", active: true }));
    await expect(
      onboardPayoutAccount(
        { lab: delegate, doctor: delegate, pharmacy: delegate },
        {
          partnerType: "LAB",
          partnerId: "lab1",
          actorId: "admin1",
          account: { accountHolderName: "City Lab", vpa: "citylab@okhdfc" },
        },
        { createContact },
      ),
    ).rejects.toMatchObject({ code: "PARTNER_NOT_APPROVED" });
    expect(createContact).not.toHaveBeenCalled();
  });

  it("onboarding stores onboardedBy (maker) on the partner row", async () => {
    const row: any = {
      id: "lab1",
      verificationStatus: "APPROVED",
      razorpayxContactId: "cont_1",
      razorpayxFundAccountId: null,
      payoutOnboardingStatus: "CONTACT_CREATED",
    };
    const delegate = {
      findUnique: async () => row,
      update: async ({ data }: any) => Object.assign(row, data),
    };
    const { status } = await onboardPayoutAccount(
      { lab: delegate, doctor: delegate, pharmacy: delegate },
      {
        partnerType: "LAB",
        partnerId: "lab1",
        actorId: "admin-maker",
        account: { accountHolderName: "City Lab", vpa: "citylab@okhdfc" },
      },
      {
        createFundAccount: async () =>
          ({ id: "fa_9", contactId: "cont_1", accountType: "vpa", active: true }) as any,
      },
    );
    expect(row.payoutOnboardedBy).toBe("admin-maker");
    expect(status.onboardedBy).toBe("admin-maker");
  });
});

describe("onboarding maker-checker cooling-off", () => {
  it("same admin blocked inside window, different admin allowed", () => {
    const now = new Date("2026-12-23T12:00:00Z");
    const onboardedAt = new Date("2026-12-23T11:00:00Z");
    expect(
      payoutOnboardingCoolingOffVerdict({
        actorId: "admin1",
        onboardedBy: "admin1",
        onboardedAt,
        now,
      }).ok,
    ).toBe(false);
    expect(
      payoutOnboardingCoolingOffVerdict({
        actorId: "admin2",
        onboardedBy: "admin1",
        onboardedAt,
        now,
      }).ok,
    ).toBe(true);
    // After the window the maker may approve (no permanent deadlock).
    expect(
      payoutOnboardingCoolingOffVerdict({
        actorId: "admin1",
        onboardedBy: "admin1",
        onboardedAt: new Date("2026-12-20T11:00:00Z"),
        now,
      }).ok,
    ).toBe(true);
    // Legacy rows without a maker are not blocked.
    expect(
      payoutOnboardingCoolingOffVerdict({
        actorId: "admin1",
        onboardedBy: null,
        onboardedAt: null,
        now,
      }).ok,
    ).toBe(true);
  });

  it("approve blocked for the onboarding admin, allowed for another", async () => {
    const { db } = fakePartnerDb({
      payoutOnboardedBy: "admin-maker",
      payoutOnboardedAt: new Date(),
    });
    const { settlement } = await generatePartnerSettlement(
      { partnerType: "DOCTOR", partnerId: "doc1", cycle },
      db,
    );
    const createPayout = vi.fn(async () => ({ id: "p1", status: "processed" }));
    await expect(
      approveAndPayPartnerSettlement(
        { settlementId: settlement.id, actorId: "admin-maker" },
        { db, createPayout },
      ),
    ).rejects.toMatchObject({ code: "ONBOARDING_MAKER_CHECKER" });
    expect(createPayout).not.toHaveBeenCalled();
    const done = await approveAndPayPartnerSettlement(
      { settlementId: settlement.id, actorId: "admin-checker" },
      { db, createPayout },
    );
    expect(done.payout.status).toBe("PAID");
  });
});

describe("partner payout VPA mode + CAS transitions", () => {
  it("VPA partner is paid with mode UPI", async () => {
    const { db } = fakePartnerDb({ payoutAccountType: "VPA" });
    const { settlement } = await generatePartnerSettlement(
      { partnerType: "DOCTOR", partnerId: "doc1", cycle },
      db,
    );
    const createPayout = vi.fn(async () => ({ id: "p1", status: "processed" }));
    await approveAndPayPartnerSettlement(
      { settlementId: settlement.id, actorId: "admin2" },
      { db, createPayout },
    );
    expect(createPayout).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "UPI" }),
    );
  });

  it("unknown provider status on a PAID payout writes nothing", async () => {
    const { db, state } = fakePartnerDb();
    const { settlement } = await generatePartnerSettlement(
      { partnerType: "DOCTOR", partnerId: "doc1", cycle },
      db,
    );
    await approveAndPayPartnerSettlement(
      { settlementId: settlement.id, actorId: "admin2" },
      { db, createPayout: async () => ({ id: "p1", status: "processed" }) },
    );
    const ledgerCount = state.ledger.length;
    const paidAt = state.payouts[0].paidAt;
    const r = await applyPartnerPayoutProviderStatus(db, {
      payout: state.payouts[0],
      providerStatus: "some-new-status",
    });
    expect(r.outcome).toBe("UNKNOWN");
    expect(state.payouts[0].status).toBe("PAID");
    expect(state.payouts[0].paidAt).toBe(paidAt);
    expect(state.ledger.length).toBe(ledgerCount);
    expect(state.settlements[0].status).toBe("PAID");
  });

  it("provider reversed after PAID restores settlement to APPROVED", async () => {
    const { db, state } = fakePartnerDb();
    const { settlement } = await generatePartnerSettlement(
      { partnerType: "DOCTOR", partnerId: "doc1", cycle },
      db,
    );
    await approveAndPayPartnerSettlement(
      { settlementId: settlement.id, actorId: "admin2" },
      { db, createPayout: async () => ({ id: "p1", status: "processed" }) },
    );
    const r = await applyPartnerPayoutProviderStatus(db, {
      payout: state.payouts[0],
      providerStatus: "reversed",
    });
    expect(r.outcome).toBe("FAILED");
    expect(state.payouts[0].status).toBe("REVERSED");
    expect(state.settlements[0].status).toBe("APPROVED");
  });
});

// ---------- (4) checkout fees client ----------

describe("parseCheckoutFees", () => {
  it("accepts server fees, falls back per-field on garbage", () => {
    expect(
      parseCheckoutFees({
        deliveryFeePaise: 4500,
        platformFeePaise: 1500,
        freeDeliveryThresholdPaise: 49900,
        gstBps: 500,
      }),
    ).toEqual({
      deliveryFeePaise: 4500,
      platformFeePaise: 1500,
      freeDeliveryThresholdPaise: 49900,
      gstBps: 500,
    });
    expect(parseCheckoutFees({ deliveryFeePaise: -5, gstBps: "x" })).toEqual({
      deliveryFeePaise: 3000,
      platformFeePaise: 1000,
      freeDeliveryThresholdPaise: 0,
      gstBps: 500,
    });
    expect(parseCheckoutFees(null).deliveryFeePaise).toBe(3000);
  });

  it("cart + checkout fetch /checkout/fees and pass fees into the plan", () => {
    for (const f of [
      "src/components/app/patient/cart.tsx",
      "src/components/app/patient/checkout.tsx",
    ]) {
      const src = read(f);
      expect(src, f).toContain("useCheckoutFees()");
      expect(src, f).toContain("fees,");
    }
    expect(read("src/lib/checkout-fees-client.ts")).toContain(
      "api\n      .get<unknown>('/checkout/fees')",
    );
  });
});

// ---------- (5) register email-OTP daily caps ----------

describe("email OTP daily caps", () => {
  it("per-recipient cap blocks after the limit", async () => {
    process.env.OTP_DAILY_LIMIT_PER_ACCOUNT = "2";
    process.env.OTP_EMAIL_DAILY_GLOBAL_LIMIT = "0"; // isolate bucket
    const email = `cap-${Date.now()}-${Math.random()}@example.in`;
    await consumeOtpEmailDailyCap(email);
    await consumeOtpEmailDailyCap(email);
    await expect(consumeOtpEmailDailyCap(email)).rejects.toBeInstanceOf(
      DailyCapExceededError,
    );
  });

  it("register route consumes IP + email caps before sending OTP", () => {
    const src = read("src/app/api/v1/auth/route.ts");
    expect(src).toContain("consumeOtpIpDailyCap(clientIp(req.headers))");
    expect(src).toContain("consumeOtpEmailDailyCap(email)");
    expect(src.indexOf("consumeOtpEmailDailyCap(email)")).toBeLessThan(
      src.indexOf("otpEmail('register'"),
    );
  });
});
