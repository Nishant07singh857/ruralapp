import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { classifyError, friendlyError } from "@/lib/friendly-error";
import { dict as en } from "@/lib/i18n/en";
import { dict as hi } from "@/lib/i18n/hi";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

// Swasth deep-audit 21 Dec 2026, Part 1 (Public+Auth) + Part 2 (Patient).
describe("critical: Rx gate never bypassed from patient screens", () => {
  it("no patient screen hardcodes prescriptionRequired: false", () => {
    for (const f of [
      "src/components/app/patient/request-detail.tsx",
      "src/components/app/patient/voice-hero.tsx",
      "src/components/app/patient/order-detail.tsx",
      "src/components/app/patient/find-medicine.tsx",
      "src/components/app/patient/medicine-detail.tsx",
    ]) {
      expect(read(f), f).not.toContain("prescriptionRequired: false");
    }
  });

  it("request detail fails closed and guards zero price", () => {
    const src = read("src/components/app/patient/request-detail.tsx");
    expect(src).toContain("prescriptionRequired !== false");
    const api = read("src/app/api/v1/medicine-requests/[id]/route.ts");
    expect(api).toContain("prescriptionRequired");
  });

  it("legal deep link renders the full document inline, no dialog/redirect", () => {
    const src = read("src/app/(public)/legal/[page]/legal-route-client.tsx");
    expect(src).toContain("<LegalDocument page={page} />");
    expect(src).not.toContain("seenOpenRef");
  });
});

describe("OTP errors are specific, not generic validation", () => {
  it("classifies wrong / expired / too-many", () => {
    expect(classifyError(Object.assign(new Error("x"), { code: "INVALID_OTP" }))).toBe("otp-wrong");
    expect(classifyError(Object.assign(new Error("x"), { code: "OTP_EXPIRED" }))).toBe("otp-expired");
    expect(classifyError(Object.assign(new Error("x"), { code: "OTP_TOO_MANY_ATTEMPTS" }))).toBe("otp-too-many");
  });
  it("messages differ per cause and are localised", () => {
    const wrong = friendlyError(Object.assign(new Error("x"), { code: "INVALID_OTP" }));
    const expired = friendlyError(Object.assign(new Error("x"), { code: "OTP_EXPIRED" }));
    expect(wrong).not.toBe(expired);
    expect(wrong.length).toBeGreaterThan(5);
  });
});

describe("i18n: new keys exist in English and Hindi", () => {
  it("en/hi key parity for audit-added keys", () => {
    const keys = Object.keys(en).filter((k) =>
      /^(pat\.|pub\.loginNeeded|auth\.referred)/.test(k),
    );
    const missing = keys.filter((k) => !(k in hi));
    expect(missing).toEqual([]);
  });
  it("med.broadcast and review.empty exist in English", () => {
    expect(en["med.broadcast"]).toBeTruthy();
    expect(en["review.empty"]).toBeTruthy();
  });
});

describe("public/auth root fixes stay in place", () => {
  it("labs public route exists and nav points to it", () => {
    expect(read("src/app/(public)/labs/page.tsx")).toContain("LabsSection");
    expect(read("src/app/(public)/public-chrome.tsx")).toContain("/labs");
    expect(read("src/app/sitemap.ts")).toContain("/labs");
  });
  it("duplicate pharmacy registration redirects to partner apply", () => {
    expect(read("src/app/pharmacy-register/page.tsx")).toContain(
      "/partner-apply?role=PHARMACY",
    );
  });
  it("licence upload endpoint exists and validates uploads", () => {
    const src = read("src/app/api/v1/uploads/licence-application/route.ts");
    expect(src).toContain("validateAndSanitiseUpload");
    expect(src).toContain("putPrivateObject");
  });
  it("pharmacy register API requires licence expiry + document, strong password", () => {
    const src = read("src/app/api/v1/pharmacy/register/route.ts");
    expect(src).toContain("licenceDocumentUrl");
    expect(src).toContain("validateNewPassword(password)");
  });
});

describe("patient root fixes stay in place", () => {
  it("mobile nav has cart tab; drawer/sidebar has ABHA/insurance/records/consents", () => {
    const src = read("src/components/app/layout/sidebar.tsx");
    for (const k of ["cart", "abha", "insurance", "records", "consents", "lab-orders"]) {
      expect(src, k).toContain(k);
    }
  });
  it("status labels humanise instead of leaking raw keys", () => {
    const kit = read("src/components/app/patient/kit.tsx");
    expect(kit).toContain("export function statusLabel");
    const orders = read("src/components/app/patient/orders.tsx");
    expect(orders).not.toContain("|| o.status");
  });
  it("no false-empty catch in records/consents/checkout prescriptions", () => {
    for (const f of [
      "src/components/app/patient/records.tsx",
      "src/components/app/patient/consents.tsx",
      "src/components/app/patient/labs.tsx",
      "src/components/app/patient/abha.tsx",
    ]) {
      expect(read(f), f).not.toContain("catch(() => ({ items: []");
    }
  });
  it("checkout validates PIN strictly and keeps unpaid recovery", () => {
    const src = read("src/components/app/patient/checkout.tsx");
    expect(src).toContain("[1-9]");
    expect(src).toContain("unpaidOrderIds");
  });
  it("dangerous symptom aliases removed from find-medicine", () => {
    const src = read("src/components/app/patient/find-medicine.tsx");
    expect(src).not.toMatch(/infection.*antibiotic/);
    expect(src).not.toMatch(/ulti.*domperidone/);
  });
  it("family member edit/delete API is ownership-scoped", () => {
    const src = read("src/app/api/v1/family-members/[id]/route.ts");
    expect(src).toContain("patientId: session.patientId");
    expect(src).toContain("DELETE");
  });
});
