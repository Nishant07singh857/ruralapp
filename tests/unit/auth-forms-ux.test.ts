import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dict as en } from "@/lib/i18n/en";
import { dict as hi } from "@/lib/i18n/hi";

/**
 * Auth + forms UX (live audit 2026-12-24): honest auth copy, linked
 * terms/privacy, DD/MM/YYYY licence expiry, visible partner steps.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const chrome = read("src/components/app/auth/auth-chrome.tsx");
const otp = read("src/components/app/auth/email-otp.tsx");
const partner = read("src/components/app/register-request.tsx");
const patient = read("src/components/app/patient-register.tsx");
const forgot = read("src/components/app/auth/forgot-password.tsx");
const reset = read("src/components/app/auth/reset-password.tsx");
const login = read("src/components/app/login.tsx");

describe("auth forms UX", () => {
  it("no auto-create claim: email-code login needs a registered account", () => {
    for (const dict of [en, hi]) {
      expect(dict["login.newHereEmail"]).not.toMatch(/automatically|अपने आप बन/);
      expect(dict["auth2.sub"]).not.toMatch(/New account or old|नया account हो या पुराना/);
    }
    // New patients get a real Register action, not just a sentence.
    expect(otp).toContain('href="/register"');
  });

  it("terms + privacy are real links on every auth screen", () => {
    expect(chrome).toContain('href="/legal/terms"');
    expect(chrome).toContain('href="/legal/privacy"');
    for (const src of [login, patient, partner, forgot, reset]) {
      expect(src).toContain("<AuthLegalLine");
    }
  });

  it("licence expiry is DD/MM/YYYY text, never a locale date input", () => {
    expect(partner).not.toContain("type: 'date'");
    expect(partner).toContain("parseDdMmYyyy");
    expect(partner).toContain("placeholder={PLACEHOLDERS[k]}");
    expect(partner).toContain("'DD/MM/YYYY'");
  });

  it("partner form: visible steps, grouped sections, progress, textarea address", () => {
    expect(partner).toContain("useState(true)"); // how-to open by default
    expect(partner).toContain("reg.section.account");
    expect(partner).toContain("reg.section.work");
    expect(partner).toContain('role="progressbar"');
    expect(partner).toContain("multiline: true");
    expect(partner).toContain("<textarea");
  });

  it("each auth screen sets its own document title (pushState nav)", () => {
    for (const src of [login, patient, partner, forgot, reset]) {
      expect(src).toContain("useAuthTitle(");
    }
  });

  it("new strings exist in en + hi (parity)", () => {
    for (const k of [
      "auth2.legalAgree", "auth2.legalAnd", "auth2.terms", "auth2.privacy",
      "auth2.legalSuffix", "auth.requiredNote", "auth.ph.name", "auth.ph.phone",
      "auth.ph.city", "auth.ph.pincode", "auth.ph.org", "auth.ph.licence",
      "auth.ph.specialty", "auth.ph.qualification", "auth.ph.vehicle",
      "auth.ph.village", "auth.ph.address", "reg.section.account",
      "reg.section.work", "reg.section.finish", "reg.expiryHint",
      "reg.expiryInvalid", "reg.progress",
    ]) {
      expect(en[k], `en ${k}`).toBeTruthy();
      expect(hi[k], `hi ${k}`).toBeTruthy();
    }
  });
});
