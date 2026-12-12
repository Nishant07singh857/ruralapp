import { describe, expect, it } from "vitest";
import { formatINR, percentOfPaise, toPaise } from "@/lib/money";

// Money is integer paise (BigInt) everywhere: 100 paise = ₹1.
// No DB/network/keys needed.

describe("toPaise", () => {
  it("converts whole rupees", () => {
    expect(toPaise(1)).toBe(100n);
    expect(toPaise(0)).toBe(0n);
    expect(toPaise(250)).toBe(25000n);
  });

  it("converts fractional rupees without float drift", () => {
    expect(toPaise(19.99)).toBe(1999n);
    expect(toPaise(0.1)).toBe(10n);
    expect(toPaise(10.5)).toBe(1050n);
  });

  it("throws on non-finite input", () => {
    expect(() => toPaise(Number.NaN)).toThrow(RangeError);
    expect(() => toPaise(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("percentOfPaise", () => {
  it("computes clean percentages exactly", () => {
    expect(percentOfPaise(10000n, 10)).toBe(1000n); // 10% of ₹100
    expect(percentOfPaise(10000n, 0)).toBe(0n);
    expect(percentOfPaise(10000n, 100)).toBe(10000n);
    expect(percentOfPaise(5000n, 18)).toBe(900n); // GST-style 18%
    expect(percentOfPaise(10000n, 2.5)).toBe(250n);
  });

  it("rounds to the nearest paise", () => {
    expect(percentOfPaise(999n, 10)).toBe(100n); // 99.9 -> 100
    expect(percentOfPaise(1n, 50)).toBe(1n); // 0.5 -> 1 (half away from zero)
  });
});

describe("formatINR", () => {
  it("renders whole rupees without decimals", () => {
    expect(formatINR(10000n)).toBe("₹100");
    expect(formatINR(0n)).toBe("₹0");
    expect(formatINR(50000)).toBe("₹500");
  });

  it("renders paise remainder with 2 decimals", () => {
    expect(formatINR(50n)).toBe("₹0.50");
    expect(formatINR(1999n)).toBe("₹19.99");
  });

  it("uses Indian digit grouping", () => {
    expect(formatINR(123456789n)).toBe("₹12,34,567.89");
  });

  it("renders negatives", () => {
    expect(formatINR(-123450n)).toBe("-₹1,234.50");
  });
});
