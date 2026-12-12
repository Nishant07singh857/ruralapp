import { describe, expect, it } from "vitest";
import {
  checkCarePlanAccess,
  computeAdherence,
  computeItemNextDue,
  itemDueState,
  occurrencesBetween,
  parseConditions,
} from "@/lib/care-plan";

const start = new Date("2026-11-01T09:00:00Z");
const refill30 = { type: "REFILL", intervalDays: 30, startAt: start, status: "ACTIVE" };

describe("care schedule next-due (anchored cadence)", () => {
  it("first due is startAt; after done, next anchored occurrence", () => {
    expect(computeItemNextDue(refill30)?.toISOString()).toBe("2026-11-01T09:00:00.000Z");
    expect(computeItemNextDue({ ...refill30, lastDoneAt: new Date("2026-11-02T09:00:00Z") })?.toISOString())
      .toBe("2026-12-01T09:00:00.000Z");
    // Done late (Dec 5 for Dec 1 due) -> next is Dec 31, cadence unshifted.
    expect(computeItemNextDue({ ...refill30, lastDoneAt: new Date("2026-12-05T09:00:00Z") })?.toISOString())
      .toBe("2026-12-31T09:00:00.000Z");
  });

  it("overdue occurrence is never skipped; paused/ended items have no due", () => {
    const state = itemDueState(refill30, new Date("2026-12-12T09:00:00Z"));
    expect(state.nextDueAt?.toISOString()).toBe("2026-11-01T09:00:00.000Z");
    expect(state.overdueDays).toBe(41);
    expect(state.reminderDue).toBe(true);
    expect(computeItemNextDue({ ...refill30, status: "PAUSED" })).toBeNull();
    expect(computeItemNextDue({
      ...refill30, endAt: new Date("2026-11-15T09:00:00Z"),
      lastDoneAt: new Date("2026-11-01T10:00:00Z"),
    })).toBeNull(); // next occurrence Dec 1 is past endAt
  });

  it("reminder window opens lead-days before due", () => {
    const item = { ...refill30, lastDoneAt: start, reminderLeadDays: 3 };
    // Next due Dec 1; Nov 27 too early, Nov 28 in window.
    expect(itemDueState(item, new Date("2026-11-27T09:00:00Z")).reminderDue).toBe(false);
    expect(itemDueState(item, new Date("2026-11-28T09:00:00Z")).reminderDue).toBe(true);
  });

  it("occurrencesBetween enumerates anchored dates in window", () => {
    const occ = occurrencesBetween(
      { type: "LAB", intervalDays: 90, startAt: start, status: "ACTIVE" },
      new Date("2026-11-01T00:00:00Z"), new Date("2027-05-01T00:00:00Z"),
    );
    expect(occ.map((d) => d.toISOString().slice(0, 10)))
      .toEqual(["2026-11-01", "2027-01-30", "2027-04-30"]);
  });
});

describe("adherence", () => {
  it("done / (expected - skipped) over trailing window", () => {
    const now = new Date("2026-12-31T09:00:00Z");
    // 30d refill from Nov 1: due Nov 1, Dec 1, Dec 31 -> 3 expected in 90d.
    const adherence = computeAdherence([refill30], [
      { dueAt: new Date("2026-11-01T09:00:00Z"), status: "DONE" },
      { dueAt: new Date("2026-12-01T09:00:00Z"), status: "SKIPPED" },
    ], now, 90);
    expect(adherence.expected).toBe(3);
    expect(adherence.done).toBe(1);
    expect(adherence.skipped).toBe(1);
    expect(adherence.rate).toBeCloseTo(0.5);
  });

  it("null rate when nothing expected; paused items excluded", () => {
    const adherence = computeAdherence(
      [{ ...refill30, status: "PAUSED" }], [], new Date("2026-12-31T09:00:00Z"), 90,
    );
    expect(adherence.expected).toBe(0);
    expect(adherence.rate).toBeNull();
  });
});

describe("caregiver consent access (fail closed)", () => {
  const dbWithConsent = (consent: any) => ({
    consent: { findFirst: async () => consent },
  });

  it("owner always allowed without consent lookup", async () => {
    const access = await checkCarePlanAccess(dbWithConsent(null), {
      patientId: "p1", patientUserId: "u1", requesterUserId: "u1",
    });
    expect(access).toEqual({ allowed: true, via: "OWNER" });
  });

  it("caregiver allowed only with recorded active consent", async () => {
    const yes = await checkCarePlanAccess(dbWithConsent({ id: "c1" }), {
      patientId: "p1", patientUserId: "u1", requesterUserId: "u2",
    });
    expect(yes).toEqual({ allowed: true, via: "CONSENT", consentId: "c1" });
    const no = await checkCarePlanAccess(dbWithConsent(null), {
      patientId: "p1", patientUserId: "u1", requesterUserId: "u2",
    });
    expect(no.allowed).toBe(false);
  });

  it("consent query is scoped: family grantee, care scopes, active, unexpired", async () => {
    let where: any = null;
    const db = { consent: { findFirst: async (args: any) => { where = args.where; return null; } } };
    await checkCarePlanAccess(db, { patientId: "p1", patientUserId: "u1", requesterUserId: "u2" });
    expect(where).toMatchObject({
      patientId: "p1", granteeId: "u2", granteeType: "FAMILY_MEMBER",
      status: "ACTIVE", revokedAt: null,
    });
    expect(where.scope.in).toContain("CARE_PLAN");
  });
});

describe("parseConditions", () => {
  it("parses JSON, arrays, csv; never throws", () => {
    expect(parseConditions('["DIABETES","THYROID"]')).toEqual(["DIABETES", "THYROID"]);
    expect(parseConditions(["DIABETES"])).toEqual(["DIABETES"]);
    expect(parseConditions("DIABETES, THYROID")).toEqual(["DIABETES", "THYROID"]);
    expect(parseConditions(null)).toEqual([]);
    expect(parseConditions("{bad json")).toEqual(["{bad json"]);
  });
});
