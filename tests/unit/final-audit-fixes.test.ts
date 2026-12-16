import { describe, expect, it } from "vitest";
import { evaluateCounterBill } from "@/lib/schedule-gate";
import { isSafeDocumentUrl, documentUrlSchema } from "@/lib/validation";
import {
  ENABLED_LANGUAGE_CODES,
  normalizePreferredLanguage,
} from "@/lib/i18n/registry";
import { adminMfaRequired, requireAdminMfa } from "@/lib/mfa-totp";
import { parseRoute, VIEW_PATHS } from "@/lib/routes";

// Final-audit fix phase (2026-12-12): regression tests for the code-able
// P0/P1 findings from audit streams A/B/C.

describe("counter bill schedule gate (create-bill)", () => {
  const rxPending = {
    verificationStatus: "PENDING",
    status: "UPLOADED",
    issuedAt: new Date(),
    items: [
      { medicineName: "Telma 40", quantity: 10 },
      { medicineName: "Cetzine 10", quantity: 10 },
      { medicineName: "Morphine", quantity: 10 },
    ],
  };
  const rxVerified = { ...rxPending, verificationStatus: "VERIFIED", status: "VERIFIED" };

  it("blocks Schedule H free-text without a verified Rx", () => {
    const d = evaluateCounterBill(
      [{ medicineName: "Telma 40", pricePaise: 11000, catalogue: { schedule: "H", prescriptionRequired: true } }],
      rxPending,
    );
    expect(d.ok).toBe(false);
    expect(d.code).toBe("VERIFIED_RX_REQUIRED");
  });

  it("blocks catalogue-unknown items without a verified Rx (fail closed)", () => {
    const d = evaluateCounterBill(
      [{ medicineName: "Telma 40", pricePaise: 11000, catalogue: null }],
      rxPending,
    );
    expect(d.ok).toBe(false);
    expect(d.code).toBe("VERIFIED_RX_REQUIRED");
  });

  it("allows H items with a verified Rx and totals explicit prices", () => {
    const d = evaluateCounterBill(
      [
        { medicineName: "Telma 40", quantity: 2, pricePaise: 11000, catalogue: { schedule: "H" } },
        { medicineName: "Cetzine 10", quantity: 1, pricePaise: 2500, catalogue: { schedule: "OTC", prescriptionRequired: false } },
      ],
      rxVerified,
    );
    expect(d.ok).toBe(true);
    expect(d.medicineTotalPaise).toBe(24500n);
  });

  it("blocks Schedule X even with a verified Rx", () => {
    const d = evaluateCounterBill(
      [{ medicineName: "Morphine", pricePaise: 5000, catalogue: { schedule: "Schedule X" } }],
      rxVerified,
    );
    expect(d.ok).toBe(false);
    expect(d.code).toBe("SCHEDULE_X_BLOCKED");
  });

  it("requires explicit price per item (no placeholder pricing)", () => {
    for (const pricePaise of [undefined, null, 0, -100, 10.5]) {
      const d = evaluateCounterBill(
        [{ medicineName: "Cetzine 10", pricePaise: pricePaise as any, catalogue: { schedule: "OTC", prescriptionRequired: false } }],
        rxPending,
      );
      expect(d.ok).toBe(false);
      expect(d.code).toBe("PRICE_REQUIRED");
    }
  });

  it("rejects items not on the prescription and empty bills", () => {
    expect(
      evaluateCounterBill(
        [{ medicineName: "Augmentin 625", pricePaise: 18000, catalogue: { schedule: "OTC", prescriptionRequired: false } }],
        rxVerified,
      ).code,
    ).toBe("ITEM_NOT_ON_PRESCRIPTION");
    expect(evaluateCounterBill([], rxVerified).code).toBe("EMPTY_ITEMS");
  });

  it("allows pure OTC bills without verification", () => {
    const d = evaluateCounterBill(
      [{ medicineName: "Cetzine 10", pricePaise: 2500, catalogue: { schedule: "OTC", prescriptionRequired: false } }],
      rxPending,
    );
    expect(d.ok).toBe(true);
    expect(d.highestSchedule).toBe("OTC");
  });
});

describe("documentUrl validation", () => {
  it("accepts https signed-storage URLs and the app signed-download path", () => {
    expect(isSafeDocumentUrl("https://storage.example.com/prescriptions/abc.pdf?token=xyz")).toBe(true);
    expect(isSafeDocumentUrl("/api/v1/uploads/prescription?bucket=prescriptions&path=a%2Fb.pdf&exp=1&token=t")).toBe(true);
  });

  it("rejects data:/blob:/javascript:/http: URLs", () => {
    expect(isSafeDocumentUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(false);
    expect(isSafeDocumentUrl("blob:https://example.com/123")).toBe(false);
    expect(isSafeDocumentUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeDocumentUrl("http://storage.example.com/x.pdf")).toBe(false);
    expect(isSafeDocumentUrl("//storage.example.com/x.pdf")).toBe(false);
    expect(isSafeDocumentUrl("")).toBe(false);
  });

  it("caps length so embedded blobs cannot be stored", () => {
    const long = "https://storage.example.com/" + "a".repeat(3000);
    expect(isSafeDocumentUrl(long)).toBe(false);
    expect(documentUrlSchema.safeParse("data:text/plain;base64," + "a".repeat(100000)).success).toBe(false);
    expect(documentUrlSchema.safeParse("https://storage.example.com/x.pdf").success).toBe(true);
  });
});

describe("preferredLanguage accepts all 13 enabled languages", () => {
  it("has exactly 13 enabled codes", () => {
    expect(ENABLED_LANGUAGE_CODES).toHaveLength(13);
  });
  it("normalises every enabled code (mr/ur were silently dropped before)", () => {
    for (const code of ENABLED_LANGUAGE_CODES) {
      expect(normalizePreferredLanguage(code)).toBe(code);
    }
    expect(normalizePreferredLanguage(" MR ")).toBe("mr");
    expect(normalizePreferredLanguage("ur")).toBe("ur");
  });
  it("rejects disabled/unknown/non-string values", () => {
    expect(normalizePreferredLanguage("brx")).toBeUndefined();
    expect(normalizePreferredLanguage("xx")).toBeUndefined();
    expect(normalizePreferredLanguage(42)).toBeUndefined();
    expect(normalizePreferredLanguage(null)).toBeUndefined();
  });
});

describe("admin MFA fail-closed default", () => {
  it("required by default in production, explicit opt-out respected", () => {
    expect(adminMfaRequired({ NODE_ENV: "production" })).toBe(true);
    expect(adminMfaRequired({ NODE_ENV: "production", ADMIN_MFA_REQUIRED: "false" })).toBe(false);
    expect(adminMfaRequired({ NODE_ENV: "production", ADMIN_MFA_REQUIRED: "true" })).toBe(true);
  });
  it("dev/test stay usable unless explicitly enabled", () => {
    expect(adminMfaRequired({ NODE_ENV: "development" })).toBe(false);
    expect(adminMfaRequired({})).toBe(false);
    expect(adminMfaRequired({ NODE_ENV: "development", ADMIN_MFA_REQUIRED: "true" })).toBe(true);
  });
  it("production admin without mfaAt is gated; non-admins are not", () => {
    expect(requireAdminMfa({ role: "ADMIN" }, { env: { NODE_ENV: "production" } })).toMatchObject({
      ok: false,
      code: "MFA_REQUIRED",
    });
    expect(requireAdminMfa({ role: "PATIENT" }, { env: { NODE_ENV: "production" } }).ok).toBe(true);
  });
});

describe("profile + prescription-upload routing", () => {
  it("/app/profile maps to the profile view (not home alias)", () => {
    expect(VIEW_PATHS.profile).toBe("/app/profile");
    expect(parseRoute("/app/profile")).toMatchObject({ kind: "app", view: "profile" });
  });
  it("/app/prescriptions/upload maps to prescription-upload view", () => {
    expect(parseRoute("/app/prescriptions/upload")).toMatchObject({
      kind: "app",
      view: "prescription-upload",
    });
  });
});
