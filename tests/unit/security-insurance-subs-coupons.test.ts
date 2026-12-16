import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checklistStatus,
  findDuplicateClaim,
  hasPreAuthApproval,
  validateClaimCreation,
  validateSettledAmount,
} from "@/lib/insurance";
import { subscriptionEntitles, effectivePlan } from "@/lib/plans";
import {
  evaluateSubscription,
  validateActivationPeriodEnd,
  validatePaymentNotConsumed,
  validateReactivateWithoutPayment,
} from "@/lib/subscription-lifecycle";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const now = new Date("2026-12-16T10:00:00Z");

const policy = {
  status: "ACTIVE",
  validFrom: new Date("2026-01-01T00:00:00Z"),
  validTo: new Date("2027-01-01T00:00:00Z"),
  verificationStatus: "VERIFIED",
  eligibilityStatus: "ELIGIBLE",
  sumInsuredPaise: 500_000n, // Rs 5,000
};
const approvedPreAuth = {
  id: "pa1", status: "APPROVED", patientId: "pat1", policyId: "pol1",
  approvedAmountPaise: 200_000n,
};
const cashless = {
  claimType: "CASHLESS", serviceType: "HOSPITAL", claimedAmountPaise: 100_000,
  patientId: "pat1", policyId: "pol1", preAuthId: "pa1",
};

describe("9. insurance cashless / policy / cap / duplicate / settled", () => {
  it("cashless without preAuthId is rejected", () => {
    const err = validateClaimCreation({
      candidate: { ...cashless, preAuthId: null }, policy, preAuth: null, now,
    });
    expect(err?.code).toBe("PREAUTH_REQUIRED");
  });

  it("cashless with non-approved or foreign pre-auth is rejected", () => {
    expect(validateClaimCreation({
      candidate: cashless, policy,
      preAuth: { ...approvedPreAuth, status: "SUBMITTED" }, now,
    })?.code).toBe("PREAUTH_NOT_APPROVED");
    expect(validateClaimCreation({
      candidate: cashless, policy,
      preAuth: { ...approvedPreAuth, status: "REJECTED" }, now,
    })?.code).toBe("PREAUTH_NOT_APPROVED");
    expect(validateClaimCreation({
      candidate: cashless, policy,
      preAuth: { ...approvedPreAuth, patientId: "someone-else" }, now,
    })?.code).toBe("PREAUTH_MISMATCH");
    expect(validateClaimCreation({
      candidate: cashless, policy,
      preAuth: { ...approvedPreAuth, policyId: "other-policy" }, now,
    })?.code).toBe("PREAUTH_MISMATCH");
  });

  it("unverified / ineligible / expired policy is rejected", () => {
    const base = { candidate: cashless, preAuth: approvedPreAuth, now };
    expect(validateClaimCreation({ ...base, policy: { ...policy, verificationStatus: "UNVERIFIED" } })?.code)
      .toBe("POLICY_NOT_VERIFIED");
    expect(validateClaimCreation({ ...base, policy: { ...policy, eligibilityStatus: "NOT_ELIGIBLE" } })?.code)
      .toBe("POLICY_NOT_VERIFIED");
    expect(validateClaimCreation({ ...base, policy: { ...policy, eligibilityStatus: "UNKNOWN" } })?.code)
      .toBe("POLICY_NOT_VERIFIED");
    expect(validateClaimCreation({
      ...base, policy: { ...policy, validTo: new Date("2026-12-01T00:00:00Z") },
    })?.code).toBe("POLICY_NOT_IN_FORCE");
    expect(validateClaimCreation({ ...base, policy: { ...policy, status: "CANCELLED" } })?.code)
      .toBe("POLICY_NOT_IN_FORCE");
  });

  it("claim above pre-auth approval or remaining sum insured is rejected", () => {
    expect(validateClaimCreation({
      candidate: { ...cashless, claimedAmountPaise: 200_001 },
      policy, preAuth: approvedPreAuth, now,
    })?.code).toBe("CLAIM_EXCEEDS_PREAUTH");
    // Existing live claims already consumed Rs 4,500 of Rs 5,000.
    expect(validateClaimCreation({
      candidate: { ...cashless, claimedAmountPaise: 100_000 },
      policy, preAuth: approvedPreAuth, now,
      existingClaims: [{
        claimType: "REIMBURSEMENT", serviceType: "MEDICINE", status: "SETTLED",
        claimedAmountPaise: 450_000, approvedAmountPaise: 450_000n,
        createdAt: new Date("2026-06-01T00:00:00Z"),
      }],
    })?.code).toBe("CLAIM_EXCEEDS_SUM_INSURED");
    expect(validateClaimCreation({
      candidate: cashless, policy: { ...policy, sumInsuredPaise: null },
      preAuth: approvedPreAuth, now,
    })?.code).toBe("POLICY_SUM_INSURED_UNKNOWN");
  });

  it("duplicate event / identical amount-window claim is rejected; cancelled retry allowed", () => {
    const existing = [{
      claimType: "CASHLESS", serviceType: "HOSPITAL", status: "SUBMITTED",
      claimedAmountPaise: 100_000, preAuthId: "pa1",
      createdAt: new Date("2026-12-10T00:00:00Z"),
    }];
    expect(findDuplicateClaim(existing, cashless, now)).not.toBeNull();
    expect(validateClaimCreation({
      candidate: cashless, policy, preAuth: approvedPreAuth, existingClaims: existing, now,
    })?.code).toBe("DUPLICATE_CLAIM");
    // Same order, different amount/pre-auth: still one claim per event.
    expect(findDuplicateClaim(
      [{ ...existing[0], preAuthId: null, orderId: "ord1", claimedAmountPaise: 5 }],
      { ...cashless, preAuthId: "pa2", orderId: "ord1", claimedAmountPaise: 999 },
      now,
    )).not.toBeNull();
    // Cancelled claim does not block a genuine retry.
    expect(findDuplicateClaim([{ ...existing[0], status: "CANCELLED" }], cashless, now)).toBeNull();
  });

  it("valid cashless claim passes; checklist approval is state, not presence", () => {
    expect(validateClaimCreation({
      candidate: cashless, policy, preAuth: approvedPreAuth, existingClaims: [], now,
    })).toBeNull();
    expect(hasPreAuthApproval({ status: "APPROVED" })).toBe(true);
    expect(hasPreAuthApproval({ status: "PARTIALLY_APPROVED" })).toBe(true);
    expect(hasPreAuthApproval({ status: "REJECTED" })).toBe(false);
    expect(hasPreAuthApproval({ status: "DRAFT" })).toBe(false);
    expect(hasPreAuthApproval(null)).toBe(false);
    // Approved cashless checklist demands the approval letter; a rejected
    // pre-auth (hasPreAuthApproval=false) never satisfies it — and claim
    // creation/submission guards above block such a claim outright.
    const cl = checklistStatus(
      { claimType: "CASHLESS", serviceType: "MEDICINE", hasPreAuthApproval: true },
      ["POLICY_CARD", "ID_PROOF", "INVOICE_BILL", "PRESCRIPTION"],
    );
    expect(cl.complete).toBe(false);
    expect(cl.missing).toContain("PREAUTH_APPROVAL");
    for (const f of [
      "src/app/api/v1/insurance/claims/route.ts",
      "src/app/api/v1/insurance/claims/[id]/route.ts",
      "src/app/api/v1/insurance/claims/[id]/submit/route.ts",
    ]) {
      expect(read(f)).not.toContain("Boolean(claim.preAuthId)");
      expect(read(f)).not.toContain("Boolean(c.preAuthId)");
      expect(read(f)).toContain("hasPreAuthApproval(");
    }
  });

  it("settled amount cannot exceed approved; no approval, no settlement", () => {
    expect(validateSettledAmount(100_000n, 100_001)).toMatch(/exceed/);
    expect(validateSettledAmount(100_000n, 100_000)).toBeNull();
    expect(validateSettledAmount(100_000n, undefined)).toBeNull();
    expect(validateSettledAmount(null, 1)).toMatch(/no approved/);
    expect(validateSettledAmount(0n, 0)).toMatch(/no approved/);
    expect(validateSettledAmount(100_000n, 0)).toMatch(/positive/);
    for (const f of [
      "src/app/api/v1/insurance/admin/decision/route.ts",
      "src/app/api/v1/insurance/callback/route.ts",
    ]) expect(read(f)).toContain("validateSettledAmount(");
  });

  it("admin insurance decision is MFA-gated", () => {
    const src = read("src/app/api/v1/insurance/admin/decision/route.ts");
    expect(src).toContain("adminMfaGate(session, 'recording an insurance decision')");
  });
});

describe("10. subscriptions: no free reactivation, expiry required, payment consumed once", () => {
  const future = new Date("2027-01-16T10:00:00Z");

  it("null expiresAt is never entitled (ACTIVE or CANCELLED)", () => {
    expect(subscriptionEntitles({ plan: "PATIENT_CARE", status: "ACTIVE", expiresAt: null }, now)).toBe(false);
    expect(subscriptionEntitles({ plan: "PATIENT_CARE", status: "CANCELLED", expiresAt: null }, now)).toBe(false);
    expect(subscriptionEntitles({ plan: "PATIENT_CARE", status: "ACTIVE", expiresAt: future }, now)).toBe(true);
    expect(effectivePlan([{ plan: "PATIENT_CARE", status: "ACTIVE", expiresAt: null }], now)).toBe("FREE");
    expect(evaluateSubscription({ status: "ACTIVE", expiresAt: null }, now).nextStatus).toBe("EXPIRED");
  });

  it("CANCELLED -> ACTIVE without payment is rejected, even unexpired", () => {
    expect(validateReactivateWithoutPayment(
      { status: "CANCELLED", expiresAt: future, cancelAtPeriodEnd: false }, now,
    )?.code).toBe("PAYMENT_REQUIRED");
    expect(validateReactivateWithoutPayment(
      { status: "CANCELLED", expiresAt: null, cancelAtPeriodEnd: false }, now,
    )?.code).toBe("PAYMENT_REQUIRED");
    expect(validateReactivateWithoutPayment(
      { status: "PAST_DUE", expiresAt: future }, now,
    )?.code).toBe("PAYMENT_REQUIRED");
    // Only undoing cancel-at-period-end on a paid, running local row is free.
    expect(validateReactivateWithoutPayment(
      { status: "ACTIVE", expiresAt: future, cancelAtPeriodEnd: true }, now,
    )).toBeNull();
    expect(validateReactivateWithoutPayment(
      { status: "ACTIVE", expiresAt: null, cancelAtPeriodEnd: true }, now,
    )?.code).toBe("PAYMENT_REQUIRED");
    expect(validateReactivateWithoutPayment(
      { status: "ACTIVE", expiresAt: future, cancelAtPeriodEnd: true, providerSubscriptionId: "sub_x" }, now,
    )?.code).toBe("PROVIDER_CANCELLED");
  });

  it("activation requires a future expiresAt", () => {
    expect(validateActivationPeriodEnd(null, now)?.code).toBe("EXPIRY_REQUIRED");
    expect(validateActivationPeriodEnd(new Date("2026-12-01T00:00:00Z"), now)?.code).toBe("EXPIRY_REQUIRED");
    expect(validateActivationPeriodEnd(future, now)).toBeNull();
  });

  it("same razorpayPaymentId cannot fund a later cycle", () => {
    expect(validatePaymentNotConsumed("pay_123", "pay_123")?.code).toBe("PAYMENT_ALREADY_CONSUMED");
    expect(validatePaymentNotConsumed("pay_123", "pay_456")).toBeNull();
    expect(validatePaymentNotConsumed(null, "")?.code).toBe("PAYMENT_REQUIRED");
    expect(validatePaymentNotConsumed(null, null)?.code).toBe("PAYMENT_REQUIRED");
  });

  it("checkout + webhook consume the payment id; schema/migration carry the unique column", () => {
    const checkout = read("src/app/api/v1/subscriptions/checkout/route.ts");
    expect(checkout).toContain("consumedRazorpayPaymentId: razorpayPaymentId");
    expect(checkout).toContain("PAYMENT_ALREADY_CONSUMED");
    // No pre-verification ACTIVE success shortcut.
    expect(checkout).not.toContain("if (subscription.status === 'ACTIVE') return ok");
    const webhook = read("src/app/api/v1/subscriptions/webhook/route.ts");
    expect(webhook).toContain("payload.event !== 'subscription.charged'");
    expect(webhook).toContain("data.consumedRazorpayPaymentId = paymentId");
    expect(read("prisma/schema.prisma")).toContain("consumedRazorpayPaymentId String? @unique");
    const migration = read(
      "prisma/migrations/20261216122000_security_subscriptions/migration.sql",
    );
    expect(migration).toContain("consumedRazorpayPaymentId");
    expect(migration).toMatch(/CREATE UNIQUE INDEX/);
  });
});

describe("15. coupons / referrals: unpredictable, owner-bound, scope + validity enforced", () => {
  it("referral + referral-coupon codes are crypto-random, never user-id derived", () => {
    const src = read("src/app/api/v1/referrals/route.ts");
    expect(src).toContain("generateToken(12)");
    expect(src).toContain("REFERRAL-${generateToken(12)}");
    expect(src).not.toContain("session.userId.slice(-6)");
    expect(src).not.toContain("session.userId.slice(-4)");
    // Only the owner's code row is redeemable; reward credits the owner.
    expect(src).toContain("where: { code, referredUserId: null }");
    expect(src).toContain("referrerId: referrerReferral.referrerId");
    expect(src).toContain("You cannot refer yourself");
    // Owner binding marker on the personal coupon.
    expect(src).toContain("[owner:${session.userId}]");
    const validate = read("src/app/api/v1/referrals/validate/route.ts");
    expect(validate).toContain("referredUserId: null");
  });

  it("coupon validate enforces pharmacy scope even when pharmacyId omitted + owner binding", () => {
    const src = read("src/app/api/v1/coupons/validate/route.ts");
    expect(src).toContain("coupon.pharmacyId !== pharmacyId");
    expect(src).not.toContain("coupon.pharmacyId && pharmacyId &&");
    expect(src).toContain("coupon.category === 'REFERRAL'");
    expect(src).toContain("owner !== session.userId");
  });

  it("coupon redeem re-checks validity/active/scope/limits atomically", () => {
    const src = read("src/app/api/v1/coupons/redeem/route.ts");
    for (const needle of [
      "COUPON_INACTIVE", "COUPON_EXPIRED", "COUPON_NOT_YET_ACTIVE",
      "COUPON_PHARMACY_SCOPE", "COUPON_OWNER_MISMATCH", "COUPON_MIN_ORDER",
      "COUPON_DISCOUNT_MISMATCH", "COUPON_ORDER_ALREADY_REDEEMED",
      "COUPON_PER_USER_LIMIT", "usageCount: { lt: coupon.usageLimit }",
      "active: true", "validFrom: { lte: now }",
    ]) expect(src).toContain(needle);
  });

  it("personal referral coupons are not publicly listed", () => {
    expect(read("src/app/api/v1/coupons/route.ts")).toContain("NOT: { category: 'REFERRAL' }");
  });

  it("admin coupon writes are MFA-gated", () => {
    const src = read("src/app/api/v1/admin/coupons/route.ts");
    expect(src).toContain("adminMfaGate(session, 'creating a coupon')");
    expect(src).toContain("adminMfaGate(session, 'changing a coupon')");
  });
});
