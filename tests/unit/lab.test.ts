import { describe, expect, it } from "vitest";
import {
  allowedNextStatuses,
  hasPrivateReport,
  isTerminalLabStatus,
  labReportAccess,
  labReportObjectKey,
  labReportUploadBlockReason,
  labTransitionBlockReason,
  labTransitionNeedsValidLicence,
  makeReportRef,
  nablBadge,
  nablSubmissionBlockReason,
  parseReportRef,
  sniffReportFileType,
} from "@/lib/lab";

// Lab state machine + report access (Partition E). Fail-closed rules:
// no skipping/backwards, REPORT_READY needs an uploaded private report,
// patients cancel only before collection, legacy public report URLs are
// never served, NABL badge only when admin-verified + unexpired.

describe("lab state machine", () => {
  it("walks the happy path BOOKED -> ... -> DELIVERED", () => {
    const path = ["BOOKED", "SAMPLE_COLLECTED", "PROCESSING", "REPORT_READY", "DELIVERED"];
    for (let i = 0; i < path.length - 1; i++) {
      expect(
        labTransitionBlockReason({ from: path[i], to: path[i + 1], actor: "lab", hasReport: true }),
      ).toBeNull();
    }
  });

  it("rejects skipping, going backwards, and same-status", () => {
    expect(labTransitionBlockReason({ from: "BOOKED", to: "PROCESSING", actor: "lab", hasReport: true })).toMatch(/Cannot transition/);
    expect(labTransitionBlockReason({ from: "PROCESSING", to: "SAMPLE_COLLECTED", actor: "lab", hasReport: true })).toMatch(/Cannot transition/);
    expect(labTransitionBlockReason({ from: "BOOKED", to: "BOOKED", actor: "lab", hasReport: false })).toMatch(/already/);
    expect(labTransitionBlockReason({ from: "BOOKED", to: "DELIVERED", actor: "admin", hasReport: true })).toMatch(/Cannot transition/);
  });

  it("DELIVERED and CANCELLED are terminal", () => {
    expect(isTerminalLabStatus("DELIVERED")).toBe(true);
    expect(isTerminalLabStatus("CANCELLED")).toBe(true);
    expect(allowedNextStatuses("DELIVERED")).toEqual([]);
    expect(allowedNextStatuses("CANCELLED")).toEqual([]);
    expect(labTransitionBlockReason({ from: "DELIVERED", to: "CANCELLED", actor: "admin", hasReport: true })).toMatch(/cannot change/);
  });

  it("cancel rules: lab/admin before processing, never during/after", () => {
    expect(labTransitionBlockReason({ from: "BOOKED", to: "CANCELLED", actor: "lab", hasReport: false })).toBeNull();
    expect(labTransitionBlockReason({ from: "SAMPLE_COLLECTED", to: "CANCELLED", actor: "admin", hasReport: false })).toBeNull();
    expect(labTransitionBlockReason({ from: "PROCESSING", to: "CANCELLED", actor: "lab", hasReport: false })).toMatch(/Cannot transition/);
    expect(labTransitionBlockReason({ from: "REPORT_READY", to: "CANCELLED", actor: "admin", hasReport: true })).toMatch(/Cannot transition/);
  });

  it("patient may only cancel own BOOKED order (actor rule)", () => {
    expect(labTransitionBlockReason({ from: "BOOKED", to: "CANCELLED", actor: "patient", hasReport: false })).toBeNull();
    expect(labTransitionBlockReason({ from: "SAMPLE_COLLECTED", to: "CANCELLED", actor: "patient", hasReport: false })).toMatch(/only cancel/);
    expect(labTransitionBlockReason({ from: "BOOKED", to: "SAMPLE_COLLECTED", actor: "patient", hasReport: false })).toMatch(/only cancel/);
  });

  it("REPORT_READY / DELIVERED require an uploaded report", () => {
    expect(labTransitionBlockReason({ from: "PROCESSING", to: "REPORT_READY", actor: "lab", hasReport: false })).toMatch(/Upload the report/);
    expect(labTransitionBlockReason({ from: "REPORT_READY", to: "DELIVERED", actor: "lab", hasReport: false })).toMatch(/Upload the report/);
    expect(labTransitionBlockReason({ from: "PROCESSING", to: "REPORT_READY", actor: "lab", hasReport: true })).toBeNull();
  });

  it("unknown statuses fail closed", () => {
    expect(labTransitionBlockReason({ from: "SAMPLE_PENDING", to: "PROCESSING", actor: "lab", hasReport: true })).toMatch(/Unknown current/);
    expect(labTransitionBlockReason({ from: "BOOKED", to: "DONE", actor: "lab", hasReport: true })).toMatch(/Unknown status/);
    expect(allowedNextStatuses("SAMPLE_PENDING")).toEqual([]);
  });

  it("licence gate applies to collection/processing only", () => {
    expect(labTransitionNeedsValidLicence("SAMPLE_COLLECTED")).toBe(true);
    expect(labTransitionNeedsValidLicence("PROCESSING")).toBe(true);
    expect(labTransitionNeedsValidLicence("REPORT_READY")).toBe(false);
    expect(labTransitionNeedsValidLicence("DELIVERED")).toBe(false);
    expect(labTransitionNeedsValidLicence("CANCELLED")).toBe(false);
  });

  it("report upload only during PROCESSING / REPORT_READY (re-upload)", () => {
    expect(labReportUploadBlockReason("PROCESSING")).toBeNull();
    expect(labReportUploadBlockReason("REPORT_READY")).toBeNull();
    expect(labReportUploadBlockReason("BOOKED")).toMatch(/Collect the sample/);
    expect(labReportUploadBlockReason("SAMPLE_COLLECTED")).toMatch(/Collect the sample/);
    expect(labReportUploadBlockReason("DELIVERED")).toMatch(/already delivered/);
    expect(labReportUploadBlockReason("CANCELLED")).toMatch(/cancelled/);
  });
});

describe("report storage reference", () => {
  it("round-trips private refs and rejects everything else", () => {
    const ref = makeReportRef("lab-orders/abc123/deadbeef.pdf");
    expect(ref).toBe("private://lab-reports/lab-orders/abc123/deadbeef.pdf");
    expect(parseReportRef(ref)).toEqual({
      kind: "private",
      bucket: "lab-reports",
      key: "lab-orders/abc123/deadbeef.pdf",
    });
    expect(hasPrivateReport(ref)).toBe(true);
  });

  it("legacy public/data URLs are never private", () => {
    for (const legacy of [
      "https://example.com/report.pdf",
      "http://cdn.example.com/x.png",
      "data:application/pdf;base64,AAAA",
      "/uploads/report.pdf",
      "private://lab-reports/../secret.pdf",
      "private://other-bucket/key.pdf",
    ]) {
      expect(parseReportRef(legacy).kind).toBe("legacy-external");
      expect(hasPrivateReport(legacy)).toBe(false);
    }
    expect(parseReportRef(null).kind).toBe("none");
    expect(parseReportRef("").kind).toBe("none");
    expect(parseReportRef(undefined).kind).toBe("none");
  });

  it("object keys carry no PHI and are sanitized", () => {
    expect(labReportObjectKey("ord_1", "PDF", "a/b c")).toBe("lab-orders/ord_1/abc.pdf");
    expect(labReportObjectKey("../etc", "", "")).toBe("lab-orders/etc/.pdf");
  });

  it("sniffs real file types from magic bytes only", () => {
    expect(sniffReportFileType(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))?.ext).toBe("pdf");
    expect(sniffReportFileType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.ext).toBe("png");
    expect(sniffReportFileType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(sniffReportFileType(webp)?.ext).toBe("webp");
    // Executable / script disguised as .pdf
    expect(sniffReportFileType(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))).toBeNull();
    expect(sniffReportFileType(new TextEncoder().encode("<html>"))).toBeNull();
    expect(sniffReportFileType(new Uint8Array([]))).toBeNull();
  });
});

describe("labReportAccess", () => {
  const order = {
    patientId: "pat1",
    labId: "lab1",
    status: "REPORT_READY",
    reportUrl: makeReportRef("lab-orders/o1/k.pdf"),
  };

  it("owning patient can download once ready/delivered", () => {
    expect(labReportAccess({ role: "PATIENT", patientId: "pat1" }, order)).toEqual({ allowed: true, via: "patient" });
    expect(labReportAccess({ role: "PATIENT", patientId: "pat1" }, { ...order, status: "DELIVERED" }).allowed).toBe(true);
  });

  it("patient cannot download before ready, nor another patient's report", () => {
    expect(labReportAccess({ role: "PATIENT", patientId: "pat1" }, { ...order, status: "PROCESSING" }))
      .toEqual({ allowed: false, reason: "not-ready" });
    expect(labReportAccess({ role: "PATIENT", patientId: "pat2" }, order))
      .toEqual({ allowed: false, reason: "not-owner" });
    expect(labReportAccess({ role: "PATIENT", patientId: null }, order).allowed).toBe(false);
  });

  it("owning lab staff (both role names) and admin can access", () => {
    expect(labReportAccess({ role: "LAB_ADMIN", labId: "lab1" }, order)).toEqual({ allowed: true, via: "lab" });
    expect(labReportAccess({ role: "LAB_OPERATOR", labId: "lab1" }, { ...order, status: "PROCESSING" }).allowed).toBe(true);
    expect(labReportAccess({ role: "ADMIN" }, order)).toEqual({ allowed: true, via: "admin" });
    expect(labReportAccess({ role: "SUPER_ADMIN" }, order).allowed).toBe(true);
  });

  it("other labs, doctors, delivery, anonymous are denied", () => {
    expect(labReportAccess({ role: "LAB_ADMIN", labId: "lab2" }, order)).toEqual({ allowed: false, reason: "not-owner" });
    expect(labReportAccess({ role: "LAB_ADMIN", labId: null }, order).allowed).toBe(false);
    expect(labReportAccess({ role: "DOCTOR" }, order)).toEqual({ allowed: false, reason: "forbidden-role" });
    expect(labReportAccess({ role: "DELIVERY_PARTNER" }, order).allowed).toBe(false);
    expect(labReportAccess({ role: null }, order).allowed).toBe(false);
    expect(labReportAccess({ role: undefined }, order).allowed).toBe(false);
  });

  it("no report / legacy external report denied to everyone incl. admin", () => {
    expect(labReportAccess({ role: "ADMIN" }, { ...order, reportUrl: null }))
      .toEqual({ allowed: false, reason: "no-report" });
    expect(labReportAccess({ role: "PATIENT", patientId: "pat1" }, { ...order, reportUrl: "https://public.example/r.pdf" }))
      .toEqual({ allowed: false, reason: "legacy-report" });
    expect(labReportAccess({ role: "ADMIN" }, { ...order, reportUrl: "https://public.example/r.pdf" }).allowed).toBe(false);
  });
});

describe("NABL badge", () => {
  const now = new Date("2026-12-12T00:00:00Z");
  const future = "2027-12-31T00:00:00Z";
  const past = "2025-01-01T00:00:00Z";

  it("shows only when verified + unexpired, with number", () => {
    const badge = nablBadge(
      { nablNumber: "MC-1234", nablValidUntil: future, nablVerifiedAt: "2026-01-01T00:00:00Z" },
      now,
    );
    expect(badge).toEqual({ verified: true, number: "MC-1234", validUntil: new Date(future).toISOString() });
  });

  it("unverified claim, expired, missing fields => no badge, no number leaked", () => {
    for (const fields of [
      { nablNumber: "MC-1234", nablValidUntil: future }, // claimed, not verified
      { nablNumber: "MC-1234", nablValidUntil: past, nablVerifiedAt: "2024-01-01T00:00:00Z" }, // expired
      { nablNumber: "MC-1234", nablVerifiedAt: "2026-01-01T00:00:00Z" }, // no validity
      { nablValidUntil: future, nablVerifiedAt: "2026-01-01T00:00:00Z" }, // no number
      {},
      null,
      undefined,
    ]) {
      const badge = nablBadge(fields, now);
      expect(badge.verified).toBe(false);
      expect(badge.number).toBeNull();
      expect(badge.validUntil).toBeNull();
    }
  });

  it("submission validation: both-or-neither, future validity", () => {
    expect(nablSubmissionBlockReason({})).toBeNull();
    expect(nablSubmissionBlockReason({ nablNumber: "MC-1", nablValidUntil: future, now })).toBeNull();
    expect(nablSubmissionBlockReason({ nablNumber: "MC-1", now })).toMatch(/nablValidUntil is required/);
    expect(nablSubmissionBlockReason({ nablValidUntil: future, now })).toMatch(/nablNumber is required/);
    expect(nablSubmissionBlockReason({ nablNumber: "MC-1", nablValidUntil: past, now })).toMatch(/in the past/);
    expect(nablSubmissionBlockReason({ nablNumber: "MC-1", nablValidUntil: "not-a-date", now })).toMatch(/valid date/);
  });
});
