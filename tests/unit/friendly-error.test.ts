import { describe, expect, it } from "vitest";
import {
  classifyError,
  friendlyError,
  friendlyErrorInfo,
} from "@/lib/friendly-error";

// Raw e.message must never reach the user. These tests pin the
// classification (status / code / message pattern) and the guarantee
// that output is always a clean localised string — never the raw
// message, never an unresolved i18n key.
describe("classifyError", () => {
  it("network: fetch TypeError, NETWORK_ERROR code, timeout", () => {
    expect(classifyError(new TypeError("Failed to fetch"))).toBe("network");
    expect(classifyError(Object.assign(new Error("x"), { code: "NETWORK_ERROR" }))).toBe("network");
    expect(classifyError(new Error("Request timed out"))).toBe("network");
  });

  it("auth: 401, UNAUTHORIZED, session expired", () => {
    expect(classifyError(Object.assign(new Error("no"), { status: 401 }))).toBe("auth");
    expect(classifyError(Object.assign(new Error("no"), { code: "UNAUTHORIZED" }))).toBe("auth");
    expect(classifyError(new Error("Session expired, please login"))).toBe("auth");
  });

  it("credentials: wrong login password is not a session expiry", () => {
    const err = Object.assign(new Error("Invalid credentials"), { status: 401, code: "INVALID_CREDENTIALS" });
    expect(classifyError(err)).toBe("credentials");
    expect(friendlyError(err, { lang: "en" })).toContain("Email or password is incorrect");
    expect(friendlyError(err, { lang: "en" })).not.toContain("session has ended");
  });

  it("permission: 403 / FORBIDDEN", () => {
    expect(classifyError(Object.assign(new Error("no"), { status: 403 }))).toBe("permission");
    expect(classifyError(Object.assign(new Error("no"), { code: "FORBIDDEN" }))).toBe("permission");
  });

  it("not-found: 404 / *_NOT_FOUND code", () => {
    expect(classifyError(Object.assign(new Error("no"), { status: 404 }))).toBe("not-found");
    expect(classifyError(Object.assign(new Error("no"), { code: "FAMILY_PROFILE_NOT_FOUND" }))).toBe("not-found");
  });

  it("validation: 400/422, INVALID_OTP, required-field text", () => {
    expect(classifyError(Object.assign(new Error("no"), { status: 422 }))).toBe("validation");
    expect(classifyError(Object.assign(new Error("no"), { code: "INVALID_OTP" }))).toBe("otp-wrong");
    expect(classifyError(new Error("Phone number is required"))).toBe("validation");
  });

  it("conflict: 409 / ALREADY_REGISTERED", () => {
    expect(classifyError(Object.assign(new Error("no"), { status: 409 }))).toBe("conflict");
    expect(classifyError(Object.assign(new Error("no"), { code: "ALREADY_REGISTERED" }))).toBe("conflict");
  });

  it("rate-limit: 429", () => {
    expect(classifyError(Object.assign(new Error("no"), { status: 429 }))).toBe("rate-limit");
  });

  it("server: 5xx and api-client 'Request failed (503)'", () => {
    expect(classifyError(Object.assign(new Error("no"), { status: 500 }))).toBe("server");
    expect(classifyError(new Error("Request failed (503)"))).toBe("server");
  });

  it("generic: unknown shapes never throw", () => {
    expect(classifyError(null)).toBe("generic");
    expect(classifyError(undefined)).toBe("generic");
    expect(classifyError("boom")).toBe("generic");
    expect(classifyError({})).toBe("generic");
    expect(classifyError(new Error("PrismaClientKnownRequestError P2002"))).toBe("generic");
  });
});

describe("friendlyError", () => {
  it("never returns the raw message", () => {
    const raw = "PrismaClientKnownRequestError: Unique constraint failed on the fields: (`phone`)";
    const out = friendlyError(new Error(raw), { lang: "en" });
    expect(out).not.toContain("Prisma");
    expect(out).not.toContain("phone");
    expect(out.length).toBeGreaterThan(0);
  });

  it("never returns an unresolved i18n key (keys may not be in dicts yet)", () => {
    for (const lang of ["en", "hi"] as const) {
      const out = friendlyError(new TypeError("Failed to fetch"), { lang });
      expect(out).not.toContain("error.friendly");
    }
  });

  it("Hindi output for lang=hi, English for lang=en", () => {
    expect(friendlyError(new TypeError("Failed to fetch"), { lang: "hi" })).toMatch(/[\u0900-\u097F]/);
    expect(friendlyError(new TypeError("Failed to fetch"), { lang: "en" })).toMatch(/internet/i);
  });

  it("retryable categories carry the retry hint; others do not", () => {
    expect(friendlyErrorInfo(new TypeError("Failed to fetch")).retryable).toBe(true);
    expect(friendlyErrorInfo(new TypeError("Failed to fetch")).retryHintKey).toBe("error.friendly.retryHint");
    expect(friendlyError(new TypeError("Failed to fetch"), { lang: "en" })).toMatch(/try again/i);
    expect(friendlyErrorInfo(Object.assign(new Error("no"), { status: 403 })).retryable).toBe(false);
    expect(friendlyError(Object.assign(new Error("no"), { status: 403 }), { lang: "en" })).not.toMatch(/try again/i);
  });

  it("caller fallback wins only for generic errors", () => {
    expect(friendlyError(new Error("weird"), "Could not save the coupon")).toBe("Could not save the coupon");
    // Known category beats the caller's guess:
    expect(friendlyError(new TypeError("Failed to fetch"), "Could not save the coupon")).toMatch(/internet/i);
  });

  it("bare i18n-key fallback is translated or dropped, never shown raw", () => {
    const out = friendlyError(new Error("weird"), "admin4.experiments.failedToLoadExperiments");
    expect(out).not.toBe("admin4.experiments.failedToLoadExperiments");
    expect(out.length).toBeGreaterThan(0);
  });

  it("explicit t is honoured when it resolves the key", () => {
    const t = (k: string) => (k === "error.friendly.network" ? "NET!" : k);
    expect(friendlyError(new TypeError("Failed to fetch"), { t })).toContain("NET!");
  });

  it("google-otp-first: email-code wording, not permission/mobile OTP", () => {
    const err = Object.assign(new Error("x"), { status: 403, code: "GOOGLE_OTP_FIRST" });
    expect(classifyError(err)).toBe("google-otp-first");
    const en = friendlyError(err, { lang: "en" });
    expect(en).toMatch(/code sent to your email/i);
    expect(en).not.toMatch(/mobile|sms/i);
    expect(friendlyError(err, { lang: "hi" })).toMatch(/ईमेल/);
  });

  it("unavailable: NOT_CONFIGURED is distinct from server error", () => {
    for (const code of ["GOOGLE_NOT_CONFIGURED", "ABDM_NOT_CONFIGURED"]) {
      const err = Object.assign(new Error("x"), { status: 503, code });
      expect(classifyError(err)).toBe("unavailable");
      expect(friendlyError(err, { lang: "en" })).toMatch(/not available yet/i);
    }
    expect(classifyError(Object.assign(new Error("x"), { status: 500 }))).toBe("server");
  });

  it("info exposes category + key for custom UI", () => {
    const info = friendlyErrorInfo(Object.assign(new Error("no"), { status: 401 }));
    expect(info).toEqual({ category: "auth", key: "error.friendly.auth", retryable: false });
  });
});
