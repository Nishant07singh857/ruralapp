import { describe, expect, it } from "vitest";
import {
  isValidIndianMobile,
  normalizeIndianPhone,
  phoneLookupVariants,
} from "@/lib/messaging/phone";

// Indian mobile normalisation for OTP/messaging: 10 digits starting 6-9,
// with optional 0 / 91 / +91 prefixes and separators.

describe("normalizeIndianPhone — valid inputs", () => {
  it("accepts a bare 10-digit mobile", () => {
    expect(normalizeIndianPhone("9876543210")).toEqual({
      e164: "+919876543210",
      national: "9876543210",
      withCountryCode: "919876543210",
      masked: "+91******3210",
    });
  });

  it("accepts +91 with spaces", () => {
    expect(normalizeIndianPhone("+91 98765 43210")?.national).toBe("9876543210");
  });

  it("accepts 91 country code without plus", () => {
    expect(normalizeIndianPhone("919876543210")?.e164).toBe("+919876543210");
  });

  it("accepts leading 0 trunk prefix", () => {
    expect(normalizeIndianPhone("09876543210")?.national).toBe("9876543210");
  });

  it("accepts dashes and parentheses anywhere", () => {
    expect(normalizeIndianPhone("+91-98765-43210")?.national).toBe("9876543210");
    expect(normalizeIndianPhone("(98765) 43210")?.national).toBe("9876543210");
  });

  it("accepts mobiles starting with 6, 7, 8 or 9", () => {
    for (const first of ["6", "7", "8", "9"]) {
      expect(normalizeIndianPhone(`${first}123456789`)?.national).toBe(`${first}123456789`);
    }
  });

  it("accepts numeric input", () => {
    expect(normalizeIndianPhone(9876543210)?.national).toBe("9876543210");
  });
});

describe("normalizeIndianPhone — invalid inputs", () => {
  it("rejects null / undefined / empty", () => {
    expect(normalizeIndianPhone(null)).toBeNull();
    expect(normalizeIndianPhone(undefined)).toBeNull();
    expect(normalizeIndianPhone("")).toBeNull();
    expect(normalizeIndianPhone("   ")).toBeNull();
  });

  it("rejects numbers starting with 0-5 (not Indian mobiles)", () => {
    expect(normalizeIndianPhone("5876543210")).toBeNull();
    expect(normalizeIndianPhone("1234567890")).toBeNull();
    expect(normalizeIndianPhone("+91 58765 43210")).toBeNull();
  });

  it("rejects too short / too long numbers", () => {
    expect(normalizeIndianPhone("987654321")).toBeNull();
    expect(normalizeIndianPhone("98765432109")).toBeNull();
    expect(normalizeIndianPhone("+91 98765432109")).toBeNull();
  });

  it("rejects landlines and non-Indian numbers", () => {
    expect(normalizeIndianPhone("01141551234")).toBeNull(); // Delhi landline
    expect(normalizeIndianPhone("+1 415 555 1234")).toBeNull(); // US
    expect(normalizeIndianPhone("+44 7700 900123")).toBeNull(); // UK
  });

  it("rejects non-numeric junk", () => {
    expect(normalizeIndianPhone("abcdefghij")).toBeNull();
    expect(normalizeIndianPhone("98765abc10")).toBeNull();
    expect(normalizeIndianPhone("+91+9876543210")).toBeNull();
  });
});

describe("isValidIndianMobile / phoneLookupVariants", () => {
  it("isValidIndianMobile mirrors normalizeIndianPhone", () => {
    expect(isValidIndianMobile("+91 98765 43210")).toBe(true);
    expect(isValidIndianMobile("12345")).toBe(false);
    expect(isValidIndianMobile(null)).toBe(false);
  });

  it("phoneLookupVariants returns every stored form", () => {
    expect(phoneLookupVariants("+91 98765 43210")).toEqual([
      "9876543210",
      "+919876543210",
      "919876543210",
      "09876543210",
    ]);
    expect(phoneLookupVariants("not-a-phone")).toEqual([]);
  });
});
