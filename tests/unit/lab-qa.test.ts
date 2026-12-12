import { describe, expect, it } from "vitest";
import {
  accreditationBookingBlockReason,
  accreditationState,
  computeTat,
  currentReportVersion,
  istDayKey,
  nextReportVersion,
  qcReleaseGate,
  reportAmendmentBlockReason,
  reportAmendmentNotification,
  reportVersionHistoryDto,
  sampleRejectionBlockReason,
  tatStats,
  type QcLogEntry,
} from "@/lib/lab-qa";

// Diagnostics QA (Partition B). Fail-closed: no daily QC = no release,
// FAIL blocks until corrective action + passing QC, amended reports
// supersede but never erase, expired verified NABL blocks new bookings.

const RELEASE = new Date("2026-12-12T10:00:00+05:30"); // IST morning
const qc = (result: string, at: string, extra: Partial<QcLogEntry> = {}): QcLogEntry => ({
  testId: "test-cbc", result, recordedAt: at, recordedBy: "lab-user", ...extra,
});

describe("qcReleaseGate", () => {
  it("passing QC today allows release", () => {
    const r = qcReleaseGate({ testId: "test-cbc", qcLogs: [qc("PASS", "2026-12-12T08:00:00+05:30")], releaseAt: RELEASE });
    expect(r).toMatchObject({ allowed: true, latestResult: "PASS" });
  });

  it("no QC today blocks (yesterday's pass does not count)", () => {
    expect(qcReleaseGate({ testId: "test-cbc", qcLogs: [], releaseAt: RELEASE }).allowed).toBe(false);
    expect(qcReleaseGate({
      testId: "test-cbc",
      qcLogs: [qc("PASS", "2026-12-11T08:00:00+05:30")],
      releaseAt: RELEASE,
    }).reason).toMatch(/No QC log/);
  });

  it("latest FAIL blocks; other test's PASS does not unblock", () => {
    const logs = [qc("PASS", "2026-12-12T07:00:00+05:30"), qc("FAIL", "2026-12-12T09:00:00+05:30"),
      { ...qc("PASS", "2026-12-12T09:30:00+05:30"), testId: "test-lft" }];
    expect(qcReleaseGate({ testId: "test-cbc", qcLogs: logs, releaseAt: RELEASE }))
      .toMatchObject({ allowed: false, latestResult: "FAIL" });
  });

  it("FAIL then PASS needs recorded corrective action", () => {
    const fail = qc("FAIL", "2026-12-12T07:00:00+05:30");
    const barePass = qc("PASS", "2026-12-12T09:00:00+05:30");
    expect(qcReleaseGate({ testId: "test-cbc", qcLogs: [fail, barePass], releaseAt: RELEASE }).reason)
      .toMatch(/corrective action/);
    const documented = qc("PASS", "2026-12-12T09:00:00+05:30", { correctiveAction: "Recalibrated, fresh control lot" });
    expect(qcReleaseGate({ testId: "test-cbc", qcLogs: [fail, documented], releaseAt: RELEASE }).allowed).toBe(true);
    const failDocumented = qc("FAIL", "2026-12-12T07:00:00+05:30", { correctiveAction: "Reagent replaced" });
    expect(qcReleaseGate({ testId: "test-cbc", qcLogs: [failDocumented, barePass], releaseAt: RELEASE }).allowed).toBe(true);
  });

  it("analyser pinning: unlabelled/other-analyser QC does not satisfy", () => {
    const logs = [qc("PASS", "2026-12-12T08:00:00+05:30", { analyserId: "analyser-2" })];
    expect(qcReleaseGate({ testId: "test-cbc", analyserId: "analyser-1", qcLogs: logs, releaseAt: RELEASE }).allowed).toBe(false);
    expect(qcReleaseGate({ testId: "test-cbc", analyserId: "analyser-2", qcLogs: logs, releaseAt: RELEASE }).allowed).toBe(true);
  });

  it("IST day boundary: 01:00 IST log counts for that IST day, not UTC day", () => {
    expect(istDayKey("2026-12-11T20:00:00Z")).toBe("2026-12-12"); // 01:30 IST next day
    const logs = [qc("PASS", "2026-12-11T20:00:00Z")];
    expect(qcReleaseGate({ testId: "test-cbc", qcLogs: logs, releaseAt: RELEASE }).allowed).toBe(true);
  });
});

describe("sample rejection", () => {
  it("valid rejection after collection; OTHER needs note", () => {
    expect(sampleRejectionBlockReason({ orderStatus: "PROCESSING", reason: "HAEMOLYSED" })).toBeNull();
    expect(sampleRejectionBlockReason({ orderStatus: "SAMPLE_COLLECTED", reason: "OTHER" })).toMatch(/note/);
    expect(sampleRejectionBlockReason({ orderStatus: "SAMPLE_COLLECTED", reason: "OTHER", note: "vial cracked" })).toBeNull();
  });
  it("cannot reject before collection, after report, or twice; bad reason rejected", () => {
    expect(sampleRejectionBlockReason({ orderStatus: "BOOKED", reason: "CLOTTED" })).toMatch(/not been collected/);
    expect(sampleRejectionBlockReason({ orderStatus: "DELIVERED", reason: "CLOTTED" })).toMatch(/cannot be rejected/);
    expect(sampleRejectionBlockReason({ orderStatus: "PROCESSING", sampleState: "RECOLLECTION_REQUESTED", reason: "CLOTTED" })).toMatch(/already rejected/);
    expect(sampleRejectionBlockReason({ orderStatus: "PROCESSING", reason: "BAD" })).toMatch(/reason must be one of/);
  });
});

describe("report amendment / versioning", () => {
  const versions = [
    { version: 1, storageKey: "lab-orders/o/a.pdf", uploadedAt: "2026-12-10T10:00:00Z", supersededAt: "2026-12-11T10:00:00Z" },
    { version: 2, storageKey: "lab-orders/o/b.pdf", uploadedAt: "2026-12-11T10:00:00Z", amendmentReason: "RESULT_CORRECTION", amendmentNote: "Hb typo" },
  ];
  it("amendment allowed after delivery with reason; not before a report exists", () => {
    expect(reportAmendmentBlockReason({ orderStatus: "DELIVERED", hasReport: true, reason: "RESULT_CORRECTION" })).toBeNull();
    expect(reportAmendmentBlockReason({ orderStatus: "PROCESSING", hasReport: false, reason: "ADDENDUM" })).toMatch(/No report exists/);
    expect(reportAmendmentBlockReason({ orderStatus: "REPORT_READY", hasReport: true, reason: "OTHER" })).toMatch(/note/);
  });
  it("next/current version and history DTO hide storage keys and patient notes", () => {
    expect(nextReportVersion(versions)).toBe(3);
    expect(nextReportVersion([])).toBe(1);
    expect(currentReportVersion(versions)?.version).toBe(2);
    const dto = reportVersionHistoryDto(versions, "patient");
    expect(dto).toHaveLength(2);
    expect(dto[0]).toMatchObject({ version: 1, isCurrent: false });
    expect(dto[1]).toMatchObject({ version: 2, isCurrent: true, amendmentNote: null });
    expect(JSON.stringify(dto)).not.toContain("lab-orders/o");
    expect(reportVersionHistoryDto(versions, "lab")[1].amendmentNote).toBe("Hb typo");
  });
  it("amendment notification carries order code only, no result PHI", () => {
    const n = reportAmendmentNotification("LAB-123456", 2);
    expect(n.message).toContain("LAB-123456");
    expect(n.type).toBe("LAB_REPORT_AMENDED");
  });
});

describe("TAT", () => {
  const base = {
    collectedAt: "2026-12-11T08:00:00Z",
    receivedAt: "2026-12-11T10:00:00Z",
    reportedAt: "2026-12-11T20:00:00Z",
  };
  it("segments and total; breach over target", () => {
    expect(computeTat(base, { targetHours: 24 })).toMatchObject({
      totalMinutes: 720, transportMinutes: 120, labMinutes: 600, breached: false, inProgress: false,
    });
    expect(computeTat(base, { targetHours: 6 }).breached).toBe(true);
  });
  it("missing timestamps are unknown, never zero; in-progress age breaches", () => {
    expect(computeTat({}, {})).toMatchObject({ totalMinutes: null, breached: false, inProgress: false });
    const open = computeTat({ collectedAt: base.collectedAt }, { targetHours: 24, now: new Date("2026-12-13T09:00:00Z") });
    expect(open).toMatchObject({ inProgress: true, ageMinutes: 2940, breached: true });
    expect(computeTat({ collectedAt: base.reportedAt, reportedAt: base.collectedAt }, {}).totalMinutes).toBeNull();
  });
  it("stats: median/p90/within-target/breach counts", () => {
    const mk = (hours: number) => ({
      collectedAt: "2026-12-11T00:00:00Z",
      reportedAt: new Date(new Date("2026-12-11T00:00:00Z").getTime() + hours * 3600_000).toISOString(),
    });
    const s = tatStats([mk(4), mk(8), mk(12), mk(30), {}], { targetHours: 24 });
    expect(s.sampleSize).toBe(4);
    expect(s.medianMinutes).toBe(480);
    expect(s.p90Minutes).toBe(1800);
    expect(s.withinTargetPct).toBe(75);
    expect(s.breachedCount).toBe(1);
    expect(s.unknownCount).toBe(1);
    expect(tatStats([], {}).medianMinutes).toBeNull();
  });
});

describe("NABL accreditation enforcement", () => {
  const now = new Date("2026-12-12T00:00:00Z");
  it("not claimed: no badge, bookings allowed", () => {
    expect(accreditationState({}, now).state).toBe("NOT_CLAIMED");
    expect(accreditationBookingBlockReason({}, now)).toBeNull();
  });
  it("claimed but unverified: no badge, bookings allowed", () => {
    const f = { nablNumber: "MC-1234", nablValidUntil: "2027-12-01" };
    expect(accreditationState(f, now)).toMatchObject({ state: "PENDING_VERIFICATION", badgeVerified: false });
    expect(accreditationBookingBlockReason(f, now)).toBeNull();
  });
  it("verified + valid: badge on; expiring soon flagged", () => {
    const f = { nablNumber: "MC-1234", nablValidUntil: "2027-06-01", nablVerifiedAt: "2026-01-01" };
    expect(accreditationState(f, now)).toMatchObject({ state: "ACTIVE", badgeVerified: true });
    expect(accreditationState({ ...f, nablValidUntil: "2026-12-25" }, now).state).toBe("EXPIRING_SOON");
  });
  it("verified + expired: badge removed AND new bookings blocked", () => {
    const f = { nablNumber: "MC-1234", nablValidUntil: "2026-11-01", nablVerifiedAt: "2025-11-01" };
    expect(accreditationState(f, now)).toMatchObject({ state: "EXPIRED", badgeVerified: false });
    expect(accreditationBookingBlockReason(f, now)).toMatch(/expired/);
  });
});
