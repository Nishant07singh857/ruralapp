import { describe, it, expect } from "vitest";
import {
  evaluateConsent,
  revokePurposeFilter,
  PLATFORM_GRANTEE_ID,
  AI_PROVIDER_GRANTEE_ID,
  type ConsentRow,
} from "@/lib/consent";
import { assistedState, assistedVerifyPrecheck } from "@/lib/assisted-ordering";
import {
  coldChainRequirement,
  evaluateEvidenceChain,
  isPrivateEvidenceRef,
  isEvidenceRefForScope,
  makeEvidenceRef,
  type EvidenceEntry,
} from "@/lib/cold-chain";
import { qcReleaseGate, qcLogBlockReason } from "@/lib/lab-qa";

// HIGH item 18: consent grantee binding, scoped revoke, assisted unknown
// status, cold-chain badge evidence binding, lab QC future-dated PASS.

const row = (over: Partial<ConsentRow>): ConsentRow => ({
  id: "c1", patientId: "p1", granteeId: "doc1", granteeType: "DOCTOR",
  scope: "PRESCRIPTIONS", status: "ACTIVE", expiresAt: null, revokedAt: null, ...over,
});

describe("consent granteeId honoured in matching", () => {
  it("share consent for doctor A does not authorise doctor B (id or type)", () => {
    expect(evaluateConsent([row({})], "PRESCRIPTION_SHARE", { type: "DOCTOR", id: "doc1" }).allowed).toBe(true);
    expect(evaluateConsent([row({})], "PRESCRIPTION_SHARE", { type: "DOCTOR", id: "doc2" }).allowed).toBe(false);
    expect(evaluateConsent([row({})], "PRESCRIPTION_SHARE", { type: "PHARMACY", id: "doc1" }).allowed).toBe(false);
    expect(evaluateConsent([row({})], "PRESCRIPTION_SHARE", { type: "DOCTOR", id: "" }).allowed).toBe(false);
  });

  it("MARKETING is bound to the exact platform grantee id", () => {
    const good = row({ scope: "MARKETING", granteeType: "PLATFORM", granteeId: PLATFORM_GRANTEE_ID });
    const impostor = row({ id: "c2", scope: "MARKETING", granteeType: "PLATFORM", granteeId: "some-ad-network" });
    expect(evaluateConsent([good], "MARKETING").allowed).toBe(true);
    expect(evaluateConsent([impostor], "MARKETING").allowed).toBe(false);
    expect(evaluateConsent([good], "MARKETING", { type: "PLATFORM", id: "some-ad-network" }).allowed).toBe(false);
    expect(evaluateConsent([good], "MARKETING", { type: "PLATFORM", id: PLATFORM_GRANTEE_ID }).allowed).toBe(true);
  });

  it("AI_PROCESSING remains bound to the exact AI-provider grantee id", () => {
    const good = row({ scope: "AI_PROCESSING", granteeType: "AI_PROVIDER", granteeId: AI_PROVIDER_GRANTEE_ID });
    const other = row({ id: "c2", scope: "AI_PROCESSING", granteeType: "AI_PROVIDER", granteeId: "other-ai" });
    expect(evaluateConsent([good], "AI_PROCESSING").allowed).toBe(true);
    expect(evaluateConsent([other], "AI_PROCESSING").allowed).toBe(false);
  });
});

describe("revoke scoped to grantee", () => {
  const rows = [
    row({ id: "a", granteeId: "doc1" }),
    row({ id: "b", granteeId: "doc2" }),
    row({ id: "c", granteeId: "doc1", scope: "PRESCRIPTION_SHARE:rx9" }),
    row({ id: "d", granteeId: "doc1", scope: "LAB_REPORTS" }),
    row({ id: "e", scope: "MARKETING", granteeType: "PLATFORM", granteeId: PLATFORM_GRANTEE_ID }),
    row({ id: "f", scope: "MARKETING", granteeType: "PLATFORM", granteeId: "ad-net" }),
    row({ id: "g", granteeId: "doc1", status: "REVOKED" }),
  ];

  it("per-grantee revoke touches only that grantee (incl. narrow shares)", () => {
    const hit = revokePurposeFilter(rows, "PRESCRIPTION_SHARE", { type: "DOCTOR", id: "doc1" });
    expect(hit.map((r) => r.id).sort()).toEqual(["a", "c"]);
  });

  it("resource-scoped revoke touches only that narrow share", () => {
    const hit = revokePurposeFilter(rows, "PRESCRIPTION_SHARE", { type: "DOCTOR", id: "doc1", resourceId: "rx9" });
    expect(hit.map((r) => r.id)).toEqual(["c"]);
  });

  it("bound-purpose revoke never touches a non-bound grantee; wrong grantee revokes nothing", () => {
    expect(revokePurposeFilter(rows, "MARKETING").map((r) => r.id)).toEqual(["e"]);
    expect(revokePurposeFilter(rows, "MARKETING", { type: "PLATFORM", id: "ad-net" })).toEqual([]);
    expect(revokePurposeFilter(rows, "MARKETING", { type: "PLATFORM", id: PLATFORM_GRANTEE_ID }).map((r) => r.id)).toEqual(["e"]);
  });

  it("purpose-level revoke (explicit, no grantee) covers all grantees of that purpose only", () => {
    const hit = revokePurposeFilter(rows, "PRESCRIPTION_SHARE");
    expect(hit.map((r) => r.id).sort()).toEqual(["a", "b", "c"]);
  });
});

describe("assisted unknown status is not CONSENTED", () => {
  const otp = { payloadHash: "h", expiresAt: new Date(Date.now() + 60_000).toISOString(), attempts: 0 };
  it("known post-consent statuses still read CONSENTED", () => {
    for (const s of ["OPEN", "RESPONDED", "SELECTED"]) expect(assistedState(s, otp)).toBe("CONSENTED");
  });
  it("unknown / typo / empty statuses read UNKNOWN and block verify", () => {
    for (const s of ["FOO", "CONSENT_PENDING", "", "open", "DELIVERED"]) {
      expect(assistedState(s, otp)).toBe("UNKNOWN");
      expect(assistedVerifyPrecheck(s, otp, "h")).toMatchObject({ ok: false, code: "REQUEST_STATUS_UNKNOWN" });
    }
  });
  it("pending/cancelled behaviour unchanged", () => {
    expect(assistedState("PENDING_CONSENT", otp)).toBe("PENDING_CONSENT");
    expect(assistedState("CANCELLED", otp)).toBe("CANCELLED");
    expect(assistedVerifyPrecheck("OPEN", otp, "h")).toMatchObject({ code: "ALREADY_CONSENTED" });
  });
});

describe("cold-chain badge bound to order evidence", () => {
  const req = coldChainRequirement({ requiresColdChain: true, storageMinC: 2, storageMaxC: 8 });
  const NOW = new Date("2026-12-12T12:00:00Z");
  const entry = (checkpoint: string, at: string, scope = "order-1"): EvidenceEntry => ({
    checkpoint, tempC: 5, recordedAt: at, recordedBy: "user-1", source: "MANUAL",
    photoRef: makeEvidenceRef(`evidence/${scope}/abc123.jpg`), orderId: "order-1",
  });
  const chain = [
    entry("STORAGE", "2026-12-12T08:00:00Z"),
    entry("DISPATCH", "2026-12-12T09:00:00Z"),
    entry("HANDOVER", "2026-12-12T10:00:00Z"),
  ];

  it("clean chain bound to the order earns the badge", () => {
    expect(evaluateEvidenceChain({ requirement: req, entries: chain, now: NOW, orderId: "order-1" }).badge).toBe(true);
  });

  it("another order's / pharmacy temp-log photo does not earn the badge", () => {
    const foreign = chain.map((e) => e.checkpoint === "DISPATCH" ? entry("DISPATCH", "2026-12-12T09:00:00Z", "order-2") : e);
    expect(evaluateEvidenceChain({ requirement: req, entries: foreign, now: NOW, orderId: "order-1" }).badge).toBe(false);
    const tempLog = chain.map((e) => e.checkpoint === "STORAGE" ? entry("STORAGE", "2026-12-12T08:00:00Z", "pharmacy-9") : e);
    expect(evaluateEvidenceChain({ requirement: req, entries: tempLog, now: NOW, orderId: "order-1" }).badge).toBe(false);
  });

  it("entry recorded for a different order fails even with a bound-looking photo", () => {
    const wrong = chain.map((e) => e.checkpoint === "HANDOVER" ? { ...e, orderId: "order-2" } : e);
    expect(evaluateEvidenceChain({ requirement: req, entries: wrong, now: NOW, orderId: "order-1" }).badge).toBe(false);
  });

  it("arbitrary private:// keys are rejected by shape", () => {
    for (const ref of [
      "private://cold-chain-evidence/anything.jpg",
      "private://cold-chain-evidence/evidence/order-1/../../secret.jpg",
      "private://cold-chain-evidence/evidence/order-1/file.pdf",
      "private://cold-chain-evidence/evidence/order-1/sub/dir.jpg",
      "private://cold-chain-evidence/order-1/abc.jpg",
      "private://other-bucket/evidence/order-1/abc.jpg",
    ]) {
      expect(isPrivateEvidenceRef(ref)).toBe(false);
      expect(isEvidenceRefForScope(ref, "order-1")).toBe(false);
    }
    expect(isPrivateEvidenceRef(makeEvidenceRef("evidence/order-1/abc123.jpg"))).toBe(true);
    expect(isEvidenceRefForScope(makeEvidenceRef("evidence/order-1/abc123.jpg"), "order-1")).toBe(true);
    expect(isEvidenceRefForScope(makeEvidenceRef("evidence/order-1/abc123.jpg"), "order-2")).toBe(false);
    const arbitrary = chain.map((e) => ({ ...e, photoRef: "private://cold-chain-evidence/whatever.jpg" }));
    expect(evaluateEvidenceChain({ requirement: req, entries: arbitrary, now: NOW, orderId: "order-1" }).badge).toBe(false);
  });
});

describe("lab QC future-dated PASS cannot satisfy release gate", () => {
  const RELEASE = new Date("2026-12-12T10:00:00+05:30");
  const qc = (result: string, at: string, extra: object = {}) => ({
    testId: "test-cbc", result, recordedAt: at, ...extra,
  });

  it("PASS later today (after release instant) does not count", () => {
    const r = qcReleaseGate({ testId: "test-cbc", qcLogs: [qc("PASS", "2026-12-12T18:00:00+05:30")], releaseAt: RELEASE });
    expect(r.allowed).toBe(false);
    expect(r.latestResult).toBeNull();
  });

  it("future PASS does not override an earlier FAIL", () => {
    const logs = [
      qc("FAIL", "2026-12-12T08:00:00+05:30", { correctiveAction: "recalibrated" }),
      qc("PASS", "2026-12-12T18:00:00+05:30"),
    ];
    expect(qcReleaseGate({ testId: "test-cbc", qcLogs: logs, releaseAt: RELEASE }).allowed).toBe(false);
  });

  it("future FAIL does not block a release that precedes it; past PASS still works", () => {
    const logs = [qc("PASS", "2026-12-12T08:00:00+05:30"), qc("FAIL", "2026-12-12T18:00:00+05:30")];
    expect(qcReleaseGate({ testId: "test-cbc", qcLogs: logs, releaseAt: RELEASE }).allowed).toBe(true);
  });

  it("stale window: yesterday's PASS does not satisfy today", () => {
    const r = qcReleaseGate({ testId: "test-cbc", qcLogs: [qc("PASS", "2026-12-11T23:00:00+05:30")], releaseAt: RELEASE });
    expect(r.allowed).toBe(false);
  });

  it("qcLogBlockReason rejects future recordedAt beyond skew", () => {
    const now = new Date("2026-12-12T10:00:00+05:30");
    expect(qcLogBlockReason({ testId: "t", result: "PASS", recordedAt: "2026-12-12T12:00:00+05:30", now })).toMatch(/future/);
    expect(qcLogBlockReason({ testId: "t", result: "PASS", recordedAt: "2026-12-12T10:04:00+05:30", now })).toBeNull();
    expect(qcLogBlockReason({ testId: "t", result: "PASS", recordedAt: "not-a-date", now })).toMatch(/valid time/);
  });
});
