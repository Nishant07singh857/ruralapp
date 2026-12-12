import { describe, expect, it } from "vitest";
import {
  computeUnitEconomics,
  costAssumptionsFromEnv,
  DEFAULT_COST_ASSUMPTIONS,
  type UnitEconomicsAggregates,
} from "@/lib/unit-economics";

const zero: UnitEconomicsAggregates = {
  ordersCount: 0,
  deliveredCount: 0,
  gmvPaise: 0n,
  platformFeePaise: 0n,
  deliveryFeePaise: 0n,
  onlinePaidPaise: 0n,
  onlinePaymentsCount: 0,
  codPaymentsCount: 0,
  otpSmsCount: 0,
  whatsappCount: 0,
  aiCallsCount: 0,
  mapsCallsCount: 0,
  walletCreditsPaise: 0n,
  walletDebitsPaise: 0n,
  walletRefundsPaise: 0n,
  walletTransactionsCount: 0,
};

describe("computeUnitEconomics zero-state (honest, no fabrication)", () => {
  it("per-order figures are null with 0 orders, fixed cost still allocated", () => {
    const r = computeUnitEconomics(zero, DEFAULT_COST_ASSUMPTIONS, 30);
    expect(r.perOrder).toBeNull();
    expect(r.perDeliveredOrder).toBeNull();
    expect(r.contributionMarginPct).toBeNull();
    expect(r.breakEvenOrdersPerMonth).toBeNull();
    expect(r.revenuePaise).toBe(0);
    // 30-day window allocates the full assumed fixed month: ₹10,100.
    expect(r.fixedAllocatedPaise).toBe(1_010_000);
    expect(r.contributionPaise).toBe(-1_010_000);
  });

  it("excluded lines pass through untouched", () => {
    const r = computeUnitEconomics(zero, DEFAULT_COST_ASSUMPTIONS, 30, ["OTP SMS excluded"]);
    expect(r.excludedLines).toEqual(["OTP SMS excluded"]);
  });
});

describe("computeUnitEconomics with real-shaped aggregates", () => {
  const agg: UnitEconomicsAggregates = {
    ...zero,
    ordersCount: 100,
    deliveredCount: 80,
    gmvPaise: 5_000_000n, // ₹50,000 GMV
    platformFeePaise: 250_000n, // ₹2,500
    deliveryFeePaise: 300_000n, // ₹3,000
    onlinePaidPaise: 2_500_000n, // half paid online
    onlinePaymentsCount: 50,
    codPaymentsCount: 50,
    otpSmsCount: 120,
    whatsappCount: 100,
    aiCallsCount: 20,
    mapsCallsCount: 0,
    walletCreditsPaise: 10_000n,
    walletDebitsPaise: -4_000n,
    walletRefundsPaise: 6_000n,
    walletTransactionsCount: 7,
  };

  it("gateway fee is bps of online-paid only (COD pays no gateway fee)", () => {
    const r = computeUnitEconomics(agg, DEFAULT_COST_ASSUMPTIONS, 30);
    const gateway = r.costLines.find((l) => l.key === "payment-gateway");
    expect(gateway?.paise).toBe(59_000); // 2.36% of ₹25,000 = ₹590
  });

  it("revenue is platform + delivery fees, not GMV", () => {
    const r = computeUnitEconomics(agg, DEFAULT_COST_ASSUMPTIONS, 30);
    expect(r.revenuePaise).toBe(550_000);
    expect(r.gmvPaise).toBe(5_000_000);
    expect(r.perOrder?.revenuePaise).toBe(5_500); // ₹55/order
  });

  it("variable lines use per-unit assumptions", () => {
    const r = computeUnitEconomics(agg, DEFAULT_COST_ASSUMPTIONS, 30);
    expect(r.costLines.find((l) => l.key === "sms-otp")?.paise).toBe(120 * 25);
    expect(r.costLines.find((l) => l.key === "whatsapp")?.paise).toBe(100 * 80);
    expect(r.costLines.find((l) => l.key === "ai")?.paise).toBe(20 * 150);
    expect(r.variableCostPaise).toBe(59_000 + 3_000 + 8_000 + 3_000);
  });

  it("fixed allocation scales with window days", () => {
    const r7 = computeUnitEconomics(agg, DEFAULT_COST_ASSUMPTIONS, 7);
    expect(r7.fixedAllocatedPaise).toBe(Math.round((400_000 * 7) / 30) + Math.round((250_000 * 7) / 30) + Math.round((260_000 * 7) / 30) + Math.round((100_000 * 7) / 30));
  });

  it("break-even uses variable contribution per order", () => {
    const r = computeUnitEconomics(agg, DEFAULT_COST_ASSUMPTIONS, 30);
    // variable contribution/order = (550000 - 73000)/100 = 4770 paise
    // fixed month 1,010,000 / 4770 = 211.7 -> 212
    expect(r.breakEvenOrdersPerMonth).toBe(212);
  });

  it("wallet net = credits + signed debits", () => {
    const r = computeUnitEconomics(agg, DEFAULT_COST_ASSUMPTIONS, 30);
    expect(r.wallet.netPaise).toBe(6_000);
    expect(r.wallet.transactionsCount).toBe(7);
  });

  it("negative variable contribution => break-even null, not a fake number", () => {
    const r = computeUnitEconomics(
      { ...agg, platformFeePaise: 0n, deliveryFeePaise: 0n },
      DEFAULT_COST_ASSUMPTIONS,
      30,
    );
    expect(r.breakEvenOrdersPerMonth).toBeNull();
    expect(r.contributionMarginPct).toBeNull(); // revenue 0
  });
});

describe("costAssumptionsFromEnv", () => {
  it("defaults when env empty, nothing overridden", () => {
    const { assumptions, overridden } = costAssumptionsFromEnv({});
    expect(assumptions).toEqual(DEFAULT_COST_ASSUMPTIONS);
    expect(overridden).toEqual([]);
  });

  it("valid override wins; invalid/negative falls back to default", () => {
    const { assumptions, overridden } = costAssumptionsFromEnv({
      COST_SMS_PER_OTP_PAISE: "18",
      COST_RAZORPAY_BPS: "-5",
      COST_HOSTING_MONTHLY_PAISE: "not-a-number",
    });
    expect(assumptions.smsPerOtpPaise).toBe(18);
    expect(assumptions.razorpayBps).toBe(DEFAULT_COST_ASSUMPTIONS.razorpayBps);
    expect(assumptions.hostingMonthlyPaise).toBe(DEFAULT_COST_ASSUMPTIONS.hostingMonthlyPaise);
    expect(overridden).toEqual(["smsPerOtpPaise"]);
  });
});
