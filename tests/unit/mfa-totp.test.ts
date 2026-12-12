import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  consumeRecoveryCode,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  hotp,
  otpauthUrl,
  parseMfaKey,
  requireAdminMfa,
  totp,
  verifyTotp,
} from "@/lib/mfa-totp";

// RFC 4226 Appendix D / RFC 6238 Appendix B test secret (ASCII).
const RFC_SECRET = Buffer.from("12345678901234567890", "ascii");

describe("HOTP RFC 4226 vectors", () => {
  it.each([
    [0, "755224"], [1, "287082"], [2, "359152"], [3, "969429"], [4, "338314"],
    [5, "254676"], [6, "287922"], [7, "162583"], [8, "399871"], [9, "520489"],
  ])("counter %i -> %s", (counter, expected) => {
    expect(hotp(RFC_SECRET, counter)).toBe(expected);
  });
});

describe("TOTP RFC 6238 vectors (SHA-1, 8 digits)", () => {
  it.each([
    [59_000, "94287082"],
    [1_111_111_109_000, "07081804"],
    [1_111_111_111_000, "14050471"],
    [1_234_567_890_000, "89005924"],
    [2_000_000_000_000, "69279037"],
    [20_000_000_000_000, "65353130"],
  ])("at %i ms -> %s", (atMs, expected) => {
    expect(totp(RFC_SECRET, atMs, 8)).toBe(expected);
  });
  it("verifyTotp accepts current and ±1 step, rejects others/malformed", () => {
    const at = 1_700_000_000_000;
    const code = totp(RFC_SECRET, at);
    expect(verifyTotp(RFC_SECRET, code, at)).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, code, at + 30_000)).not.toBeNull(); // drift
    expect(verifyTotp(RFC_SECRET, code, at + 5 * 60_000)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "abcdef", at)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "", at)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "000000", at)).toBeNull();
  });
});

describe("base32", () => {
  it("round-trips and matches RFC 4648", () => {
    expect(base32Encode(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
    expect(base32Decode("MZXW6YTBOI").toString()).toBe("foobar");
    const secret = Buffer.from("12345678901234567890");
    expect(base32Decode(base32Encode(secret))).toEqual(secret);
  });
  it("otpauth URL carries secret/issuer/params", () => {
    const url = otpauthUrl({ secretBase32: "JBSWY3DPEHPK3PXP", account: "admin@example.in" });
    expect(url).toContain("otpauth://totp/");
    expect(url).toContain("secret=JBSWY3DPEHPK3PXP");
    expect(url).toContain("digits=6");
  });
});

describe("secret encryption at rest", () => {
  const key = parseMfaKey(Buffer.alloc(32, 7).toString("base64"));
  it("round-trips; stored form is not plaintext", () => {
    const stored = encryptSecret(RFC_SECRET, key);
    expect(stored.startsWith("v1.")).toBe(true);
    expect(stored).not.toContain(RFC_SECRET.toString("base64"));
    expect(decryptSecret(stored, key)).toEqual(RFC_SECRET);
  });
  it("wrong key / tamper throws (fail-closed)", () => {
    const stored = encryptSecret(RFC_SECRET, key);
    expect(() => decryptSecret(stored, Buffer.alloc(32, 9))).toThrow();
    const tampered = stored.slice(0, -2) + "AA";
    expect(() => decryptSecret(tampered, key)).toThrow();
  });
  it("parseMfaKey fails closed on missing/short key", () => {
    expect(() => parseMfaKey(undefined)).toThrow(/fail-closed/);
    expect(() => parseMfaKey("")).toThrow();
    expect(() => parseMfaKey(Buffer.alloc(16).toString("base64"))).toThrow(/32 bytes/);
    expect(parseMfaKey("a".repeat(64))).toHaveLength(32); // hex form
  });
});

describe("recovery codes", () => {
  it("are single-use and stored hashed", () => {
    const { codes, hashes } = generateRecoveryCodes(3);
    expect(hashes.join()).not.toContain(codes[0].replace("-", ""));
    const remaining = consumeRecoveryCode(hashes, codes[0].toLowerCase());
    expect(remaining).toHaveLength(2);
    expect(consumeRecoveryCode(remaining!, codes[0])).toBeNull(); // reuse rejected
    expect(consumeRecoveryCode(hashes, "WRONG-CODE1")).toBeNull();
  });
});

describe("requireAdminMfa enforcement gate", () => {
  const on = { ADMIN_MFA_REQUIRED: "true" } as Record<string, string>;
  const off = {} as Record<string, string>;
  it("default off: admin without MFA still passes (no lockout on deploy)", () => {
    expect(requireAdminMfa({ role: "ADMIN" }, { env: off })).toEqual({ ok: true, reason: "not_required" });
  });
  it("on: admin without mfaAt is rejected; fresh mfaAt passes; stale rejected", () => {
    expect(requireAdminMfa({ role: "SUPER_ADMIN" }, { env: on })).toMatchObject({ ok: false, code: "MFA_REQUIRED" });
    const now = 1_700_000_000;
    expect(requireAdminMfa({ role: "ADMIN", mfaAt: now - 60 }, { env: on, nowSec: now }).ok).toBe(true);
    expect(requireAdminMfa({ role: "ADMIN", mfaAt: now - 13 * 3600 }, { env: on, nowSec: now })).toMatchObject({
      ok: false,
      code: "MFA_STALE",
    });
  });
  it("non-admins are not gated here (requireRole owns role checks)", () => {
    expect(requireAdminMfa({ role: "PATIENT" }, { env: on }).ok).toBe(true);
    expect(requireAdminMfa(null, { env: on }).ok).toBe(true);
  });
});
