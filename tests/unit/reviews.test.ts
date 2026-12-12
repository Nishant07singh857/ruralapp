import { describe, expect, it } from "vitest";
import {
  bayesianAverage,
  checkReviewEligibility,
  detectAbuseFlags,
  initialModerationStatus,
  isPublicReview,
  normalizeReviewText,
  rankingScore,
  rawAverage,
  type RecentReview,
} from "@/lib/reviews";

const deliveredOrder = {
  patientId: "pat1",
  pharmacyId: "ph1",
  status: "DELIVERED",
  deliveryPartnerId: "partner1",
};

describe("checkReviewEligibility", () => {
  it("pharmacy + delivery reviews on own delivered order pass", () => {
    expect(
      checkReviewEligibility({ targetType: "PHARMACY", targetId: "ph1", patientId: "pat1", order: deliveredOrder }).ok,
    ).toBe(true);
    expect(
      checkReviewEligibility({ targetType: "DELIVERY", targetId: "partner1", patientId: "pat1", order: deliveredOrder }).ok,
    ).toBe(true);
  });

  it("rejects non-delivered, non-owned and target-mismatched orders", () => {
    expect(
      checkReviewEligibility({
        targetType: "PHARMACY", targetId: "ph1", patientId: "pat1",
        order: { ...deliveredOrder, status: "OUT_FOR_DELIVERY" },
      }).code,
    ).toBe("ORDER_NOT_DELIVERED");
    expect(
      checkReviewEligibility({
        targetType: "PHARMACY", targetId: "ph1", patientId: "someone-else", order: deliveredOrder,
      }).code,
    ).toBe("ORDER_NOT_OWNED");
    expect(
      checkReviewEligibility({
        targetType: "PHARMACY", targetId: "other-pharmacy", patientId: "pat1", order: deliveredOrder,
      }).code,
    ).toBe("TARGET_MISMATCH");
    expect(
      checkReviewEligibility({
        targetType: "DELIVERY", targetId: "other-partner", patientId: "pat1", order: deliveredOrder,
      }).code,
    ).toBe("TARGET_MISMATCH");
    expect(
      checkReviewEligibility({ targetType: "PHARMACY", targetId: "ph1", patientId: "pat1", order: null }).code,
    ).toBe("ORDER_REQUIRED");
    expect(
      checkReviewEligibility({ targetType: "PHARMACY", targetId: "ph1", patientId: null, order: deliveredOrder }).code,
    ).toBe("NOT_A_PATIENT");
  });

  it("doctor review needs own completed appointment with that doctor", () => {
    const appt = { patientId: "pat1", doctorId: "doc1", status: "COMPLETED" };
    expect(checkReviewEligibility({ targetType: "DOCTOR", targetId: "doc1", patientId: "pat1", appointment: appt }).ok).toBe(true);
    expect(
      checkReviewEligibility({
        targetType: "DOCTOR", targetId: "doc1", patientId: "pat1",
        appointment: { ...appt, status: "SCHEDULED" },
      }).code,
    ).toBe("APPOINTMENT_NOT_COMPLETED");
    expect(
      checkReviewEligibility({ targetType: "DOCTOR", targetId: "doc2", patientId: "pat1", appointment: appt }).code,
    ).toBe("TARGET_MISMATCH");
  });

  it("lab review needs own completed lab order", () => {
    const lab = { patientId: "pat1", labId: "lab1", status: "REPORT_READY" };
    expect(checkReviewEligibility({ targetType: "LAB", targetId: "lab1", patientId: "pat1", labOrder: lab }).ok).toBe(true);
    expect(
      checkReviewEligibility({
        targetType: "LAB", targetId: "lab1", patientId: "pat1",
        labOrder: { ...lab, status: "PROCESSING" },
      }).code,
    ).toBe("LAB_ORDER_NOT_COMPLETED");
  });
});

describe("bayesian aggregation", () => {
  it("one 5-star review does not outrank many 4.6 reviews", () => {
    const oneHit = bayesianAverage(5, 1);
    const established = bayesianAverage(920, 200); // avg 4.6
    expect(oneHit).toBeLessThan(established);
    expect(established).toBeCloseTo(4.56, 1);
  });

  it("zero reviews = prior mean, raw average null", () => {
    expect(bayesianAverage(0, 0)).toBe(3.8);
    expect(rawAverage(0, 0)).toBeNull();
    expect(rawAverage(9, 2)).toBe(4.5);
    expect(rankingScore(5, 1)).toBe(bayesianAverage(5, 1));
  });

  it("converges to raw average as count grows", () => {
    expect(bayesianAverage(4000, 1000)).toBeCloseTo(4.0, 1);
  });
});

const NOW = new Date("2026-12-12T12:00:00Z");
function recent(partial: Partial<RecentReview>): RecentReview {
  return {
    userId: "u1",
    targetType: "PHARMACY",
    targetId: "ph1",
    rating: 5,
    title: null,
    comment: "good service overall",
    createdAt: new Date(NOW.getTime() - 30 * 60_000),
    ...partial,
  };
}
const candidate = {
  userId: "u1",
  targetType: "PHARMACY",
  targetId: "ph1",
  rating: 5,
  title: null,
  comment: "great experience here",
};

describe("detectAbuseFlags", () => {
  it("clean review has no flags and publishes", () => {
    const flags = detectAbuseFlags(candidate, [recent({ comment: "different words entirely" })], NOW);
    expect(flags).toEqual([]);
    expect(initialModerationStatus(flags)).toBe("APPROVED");
  });

  it("velocity: 5 reviews in 24h flags the next", () => {
    const history = Array.from({ length: 5 }, (_, i) =>
      recent({ targetId: `ph${i}`, comment: `unique text number ${i}`, createdAt: new Date(NOW.getTime() - i * 60_000) }),
    );
    expect(detectAbuseFlags(candidate, history, NOW)).toContain("VELOCITY");
  });

  it("duplicate text: same user anywhere, or anyone on same target", () => {
    const mineElsewhere = [recent({ targetId: "ph-other", comment: "Great experience here!!" })];
    expect(detectAbuseFlags(candidate, mineElsewhere, NOW)).toContain("DUPLICATE_TEXT");
    const theirsSameTarget = [recent({ userId: "u2", comment: "great experience here" })];
    expect(detectAbuseFlags(candidate, theirsSameTarget, NOW)).toContain("DUPLICATE_TEXT");
    const theirsOtherTarget = [recent({ userId: "u2", targetId: "ph-other", comment: "great experience here" })];
    expect(detectAbuseFlags(candidate, theirsOtherTarget, NOW)).not.toContain("DUPLICATE_TEXT");
  });

  it("rating burst: 5th same-extreme rating on target within an hour", () => {
    const burst = Array.from({ length: 4 }, (_, i) =>
      recent({ userId: `burst${i}`, rating: 5, comment: `burst text ${i} words` }),
    );
    expect(detectAbuseFlags(candidate, burst, NOW)).toContain("RATING_BURST");
    // Mixed ratings are not a burst.
    const mixed = burst.map((r, i) => ({ ...r, rating: i % 2 ? 4 : 5 }));
    expect(detectAbuseFlags(candidate, mixed, NOW)).not.toContain("RATING_BURST");
    // Old reviews outside the window do not count.
    const old = burst.map((r) => ({ ...r, createdAt: new Date(NOW.getTime() - 2 * 60 * 60_000) }));
    expect(detectAbuseFlags(candidate, old, NOW)).not.toContain("RATING_BURST");
  });

  it("flagged reviews wait for moderation; public check", () => {
    expect(initialModerationStatus(["VELOCITY"])).toBe("PENDING_REVIEW");
    expect(isPublicReview({ hidden: false, moderationStatus: "APPROVED" })).toBe(true);
    expect(isPublicReview({ hidden: false, moderationStatus: "PENDING_REVIEW" })).toBe(false);
    expect(isPublicReview({ hidden: true, moderationStatus: "APPROVED" })).toBe(false);
  });

  it("normalizeReviewText strips case/punctuation", () => {
    expect(normalizeReviewText("Great!", "  Service...  ")).toBe("great service");
  });
});
