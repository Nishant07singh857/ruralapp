import { describe, expect, it } from "vitest";
import {
  PLANS,
  effectivePlan,
  hasFeature,
  planPricePaise,
  requiredPlanFor,
  requireFeature,
  subscriptionEntitles,
} from "@/lib/plans";

const now = new Date("2026-12-12T10:00:00Z");
const future = new Date("2027-01-12T10:00:00Z");
const past = new Date("2026-12-01T10:00:00Z");

describe("plan catalogue + feature matrix", () => {
  it("prices are paise and legacy Pro prices unchanged", () => {
    expect(planPricePaise("PHARMACY_PRO", "MONTHLY")).toBe(49900n);
    expect(planPricePaise("PHARMACY_PRO", "YEARLY")).toBe(499900n);
    expect(planPricePaise("DOCTOR_PRO", "MONTHLY")).toBe(29900n);
    expect(planPricePaise("PATIENT_CARE", "MONTHLY")).toBe(9900n);
    expect(planPricePaise("FREE", "MONTHLY")).toBe(0n);
  });

  it("each paid feature maps to exactly its plan; refill reminders are free", () => {
    expect(requiredPlanFor("pharmacy.forecast")).toBe("PHARMACY_PRO");
    expect(requiredPlanFor("doctor.owned_labs")).toBe("DOCTOR_PRO");
    expect(requiredPlanFor("patient.care_plan")).toBe("PATIENT_CARE");
    expect(requiredPlanFor("patient.family_caregiver")).toBe("PATIENT_CARE");
    expect(requiredPlanFor("patient.refill_reminders")).toBe("FREE");
    // No cross-plan leakage.
    expect(PLANS.PATIENT_CARE.features).not.toContain("pharmacy.forecast");
    expect(PLANS.PHARMACY_PRO.features).not.toContain("patient.care_plan");
  });
});

describe("entitlement windows", () => {
  it("ACTIVE/CANCELLED entitle until period end only", () => {
    expect(subscriptionEntitles({ plan: "PHARMACY_PRO", status: "ACTIVE", expiresAt: future }, now)).toBe(true);
    expect(subscriptionEntitles({ plan: "PHARMACY_PRO", status: "ACTIVE", expiresAt: past }, now)).toBe(false);
    // Cancel-at-period-end keeps access for the paid period.
    expect(subscriptionEntitles({ plan: "PHARMACY_PRO", status: "CANCELLED", expiresAt: future }, now)).toBe(true);
    expect(subscriptionEntitles({ plan: "PHARMACY_PRO", status: "CANCELLED", expiresAt: past }, now)).toBe(false);
  });

  it("PAST_DUE entitles only inside grace, never before first payment", () => {
    // Renewal failed 2026-12-01, grace = +7d -> still entitled on 12-05.
    expect(subscriptionEntitles(
      { plan: "DOCTOR_PRO", status: "PAST_DUE", expiresAt: new Date("2026-12-01T10:00:00Z") },
      new Date("2026-12-05T10:00:00Z"),
    )).toBe(true);
    // Grace over by 12-12.
    expect(subscriptionEntitles(
      { plan: "DOCTOR_PRO", status: "PAST_DUE", expiresAt: past }, now,
    )).toBe(false);
    // Awaiting first payment: no period end -> never entitled.
    expect(subscriptionEntitles(
      { plan: "PATIENT_CARE", status: "PAST_DUE", expiresAt: null }, now,
    )).toBe(false);
    expect(subscriptionEntitles({ plan: "DOCTOR_PRO", status: "EXPIRED", expiresAt: future }, now)).toBe(false);
    expect(subscriptionEntitles({ plan: "DOCTOR_PRO", status: "PAUSED", expiresAt: future }, now)).toBe(false);
  });

  it("effectivePlan/hasFeature resolve from rows, FREE fallback", () => {
    expect(effectivePlan([], now)).toBe("FREE");
    expect(hasFeature([], "patient.refill_reminders", now)).toBe(true);
    expect(hasFeature([], "patient.care_plan", now)).toBe(false);
    const subs = [{ plan: "PATIENT_CARE", status: "ACTIVE", expiresAt: future }];
    expect(effectivePlan(subs, now)).toBe("PATIENT_CARE");
    expect(hasFeature(subs, "patient.care_plan", now)).toBe(true);
    expect(hasFeature(subs, "pharmacy.forecast", now)).toBe(false);
  });
});

describe("requireFeature gate", () => {
  const dbWith = (subs: any[]) => ({
    subscription: { findMany: async () => subs },
  });

  it("denies with 402 upgrade payload naming the required plan + price", async () => {
    const gate = await requireFeature("u1", "pharmacy.forecast", { db: dbWith([]), now });
    expect(gate.ok).toBe(false);
    if (!gate.ok) {
      expect(gate.status).toBe(402);
      expect(gate.body.error.code).toBe("PLAN_UPGRADE_REQUIRED");
      expect(gate.body.error.currentPlan).toBe("FREE");
      expect(gate.body.error.requiredPlan).toBe("PHARMACY_PRO");
      expect(gate.body.error.upgrade.monthlyPaise).toBe(49900);
    }
  });

  it("allows entitled users and admin bypass, without DB for free features", async () => {
    const subs = [{ plan: "PATIENT_CARE", status: "ACTIVE", expiresAt: future }];
    const gate = await requireFeature("u1", "patient.care_plan", { db: dbWith(subs), now });
    expect(gate).toMatchObject({ ok: true, plan: "PATIENT_CARE" });
    expect((await requireFeature("u2", "doctor.analytics", { role: "ADMIN" })).ok).toBe(true);
    expect((await requireFeature("u3", "patient.refill_reminders")).ok).toBe(true);
  });

  it("expired plan is denied (no stale entitlement)", async () => {
    const subs = [{ plan: "DOCTOR_PRO", status: "ACTIVE", expiresAt: past }];
    const gate = await requireFeature("u1", "doctor.owned_labs", { db: dbWith(subs), now });
    expect(gate.ok).toBe(false);
  });
});
