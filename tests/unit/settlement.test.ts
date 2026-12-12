import { describe, expect, it } from "vitest";
import {
  accountBalancePaise,
  assertLedgerBalanced,
  bpsOfPaise,
  buildInvoiceData,
  buildPayoutLedgerEntries,
  buildSettlementLedgerEntries,
  computeSettlement,
  financialYearLabel,
  invoiceNumber,
  ledgerTotals,
  previousCompletedCycle,
  reconcile,
  resolveCommissionRateBps,
  weeklyCycleFor,
  type CommissionRuleInput,
} from "@/lib/settlement";

// Pure-logic tests: no DB, network, or keys. Money is integer paise.

const rules: CommissionRuleInput[] = [
  { scope: "DEFAULT", rateBps: 1200 }, // 12%
  { scope: "CATEGORY", category: "antibiotic", rateBps: 800 }, // 8%
  { scope: "PHARMACY", pharmacyId: "ph1", rateBps: 500 }, // 5% override
];

describe("bpsOfPaise", () => {
  it("computes exact bps amounts", () => {
    expect(bpsOfPaise(10000n, 1000)).toBe(1000n); // 10% of ₹100
    expect(bpsOfPaise(10000n, 0)).toBe(0n);
    expect(bpsOfPaise(999n, 1000)).toBe(100n); // 99.9 -> 100
    expect(bpsOfPaise(1n, 5000)).toBe(1n); // 0.5 paise rounds away from zero
    expect(bpsOfPaise(-10000n, 1000)).toBe(-1000n);
  });
  it("rejects out-of-range bps", () => {
    expect(() => bpsOfPaise(100n, 10001)).toThrow(RangeError);
    expect(() => bpsOfPaise(100n, -1)).toThrow(RangeError);
    expect(() => bpsOfPaise(100n, 1.5)).toThrow(RangeError);
  });
});

describe("resolveCommissionRateBps precedence", () => {
  it("pharmacy override beats category and default", () => {
    expect(
      resolveCommissionRateBps(rules, { pharmacyId: "ph1", category: "antibiotic" }),
    ).toEqual({ rateBps: 500, source: "PHARMACY" });
  });
  it("category beats default (case-insensitive)", () => {
    expect(
      resolveCommissionRateBps(rules, { pharmacyId: "ph2", category: "Antibiotic" }),
    ).toEqual({ rateBps: 800, source: "CATEGORY" });
  });
  it("default rule beats env default", () => {
    expect(resolveCommissionRateBps(rules, { pharmacyId: "ph2", category: "vitamin" })).toEqual({
      rateBps: 1200,
      source: "DEFAULT_RULE",
    });
  });
  it("falls back to config default when no rule applies", () => {
    expect(
      resolveCommissionRateBps([], { pharmacyId: "ph2", defaultBps: 1500 }),
    ).toEqual({ rateBps: 1500, source: "ENV_DEFAULT" });
  });
  it("ignores inactive and out-of-window rules", () => {
    const dated: CommissionRuleInput[] = [
      { scope: "PHARMACY", pharmacyId: "ph1", rateBps: 100, active: false },
      {
        scope: "PHARMACY",
        pharmacyId: "ph1",
        rateBps: 200,
        effectiveTo: new Date("2026-01-01T00:00:00Z"),
      },
      { scope: "DEFAULT", rateBps: 1200 },
    ];
    expect(
      resolveCommissionRateBps(dated, {
        pharmacyId: "ph1",
        at: new Date("2026-06-01T00:00:00Z"),
      }).rateBps,
    ).toBe(1200);
  });
});

describe("weekly cycle (IST, Mon-Sun)", () => {
  it("maps a Saturday IST to that week's Monday", () => {
    // 2026-12-12 is a Saturday; IST noon = 06:30 UTC.
    const cycle = weeklyCycleFor(new Date("2026-12-12T06:30:00Z"));
    expect(cycle.cycleKey).toBe("W-2026-12-07");
    expect(cycle.periodStart.toISOString()).toBe("2026-12-06T18:30:00.000Z"); // Mon 00:00 IST
    expect(cycle.periodEnd.toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });
  it("Sunday night IST still belongs to the ending week", () => {
    const cycle = weeklyCycleFor(new Date("2026-12-13T18:29:00Z")); // Sun 23:59 IST
    expect(cycle.cycleKey).toBe("W-2026-12-07");
  });
  it("previousCompletedCycle returns the week before the current one", () => {
    const prev = previousCompletedCycle(new Date("2026-12-12T06:30:00Z"));
    expect(prev.cycleKey).toBe("W-2026-11-30");
    expect(prev.periodEnd.toISOString()).toBe("2026-12-06T18:30:00.000Z");
  });
});

describe("computeSettlement", () => {
  it("applies category commission per item, GST on commission, TDS on gross", () => {
    const computed = computeSettlement({
      pharmacyId: "ph2", // no pharmacy override
      rules,
      config: { defaultCommissionBps: 1000, gstOnCommissionBps: 1800, tdsBps: 100 },
      orders: [
        {
          orderId: "o1",
          grossPaise: 100000n, // ₹1000
          deliveryFeePaise: 4000n,
          items: [
            { category: "antibiotic", amountPaise: 60000n }, // 8% = 4800
            { category: "vitamin", amountPaise: 40000n }, // 12% default rule = 4800
          ],
        },
      ],
    });
    expect(computed.commissionPaise).toBe(9600n);
    expect(computed.gstOnCommissionPaise).toBe(1728n); // 18% of 9600
    expect(computed.tdsPaise).toBe(1000n); // 1% of gross
    // net = 100000 + 4000 - 9600 - 1728 - 1000
    expect(computed.netPayablePaise).toBe(91672n);
    expect(computed.lines[0].effectiveRateBps).toBe(960);
  });

  it("pharmacy override applies to every item", () => {
    const computed = computeSettlement({
      pharmacyId: "ph1",
      rules,
      config: { gstOnCommissionBps: 0, tdsBps: 0 },
      orders: [{ orderId: "o1", grossPaise: 100000n }],
    });
    expect(computed.commissionPaise).toBe(5000n); // 5%
    expect(computed.netPayablePaise).toBe(95000n);
  });

  it("refunds reduce net payable and negative net is not floored", () => {
    const computed = computeSettlement({
      pharmacyId: "ph2",
      rules: [],
      config: { defaultCommissionBps: 1000, gstOnCommissionBps: 1800, tdsBps: 0 },
      orders: [{ orderId: "o1", grossPaise: 10000n, refundPaise: 20000n }],
    });
    expect(computed.netPayablePaise).toBe(10000n - 1000n - 180n - 20000n);
    expect(computed.netPayablePaise).toBeLessThan(0n);
  });

  it("empty order set settles to zero", () => {
    const computed = computeSettlement({ pharmacyId: "ph2", orders: [] });
    expect(computed.orderCount).toBe(0);
    expect(computed.netPayablePaise).toBe(0n);
  });
});

describe("double-entry ledger", () => {
  const computed = computeSettlement({
    pharmacyId: "ph2",
    rules,
    config: { gstOnCommissionBps: 1800, tdsBps: 100 },
    orders: [
      { orderId: "o1", grossPaise: 100000n, deliveryFeePaise: 4000n, refundPaise: 5000n },
      { orderId: "o2", grossPaise: 50000n },
    ],
  });

  it("settlement entries balance exactly", () => {
    const entries = buildSettlementLedgerEntries(computed, "s1");
    const totals = ledgerTotals(entries);
    expect(totals.balanced).toBe(true);
    expect(totals.debitPaise).toBe(154000n); // gross 150000 + delivery 4000
    expect(() => assertLedgerBalanced(entries)).not.toThrow();
    expect(accountBalancePaise(entries, "PHARMACY_PAYABLE")).toBe(computed.netPayablePaise);
  });

  it("negative net flips payable to a debit and still balances", () => {
    const negative = computeSettlement({
      pharmacyId: "ph2",
      config: { defaultCommissionBps: 1000, gstOnCommissionBps: 1800, tdsBps: 0 },
      orders: [{ orderId: "o1", grossPaise: 10000n, refundPaise: 50000n }],
    });
    const entries = buildSettlementLedgerEntries(negative, "s2");
    expect(ledgerTotals(entries).balanced).toBe(true);
    expect(accountBalancePaise(entries, "PHARMACY_PAYABLE")).toBe(negative.netPayablePaise);
  });

  it("payout entries zero out the payable balance", () => {
    const settlementEntries = buildSettlementLedgerEntries(computed, "s1");
    const payoutEntries = buildPayoutLedgerEntries(computed.netPayablePaise, "p1");
    expect(ledgerTotals(payoutEntries).balanced).toBe(true);
    expect(
      accountBalancePaise([...settlementEntries, ...payoutEntries], "PHARMACY_PAYABLE"),
    ).toBe(0n);
  });

  it("imbalance is detected", () => {
    expect(() =>
      assertLedgerBalanced([
        { account: "PHARMACY_PAYABLE", direction: "CREDIT", amountPaise: 100n },
      ]),
    ).toThrow(/imbalance/);
  });
});

describe("invoice data", () => {
  it("numbers invoices by Indian financial year", () => {
    expect(financialYearLabel(new Date("2026-12-12T00:00:00Z"))).toBe("2026-27");
    expect(financialYearLabel(new Date("2027-02-01T00:00:00Z"))).toBe("2026-27");
    expect(financialYearLabel(new Date("2027-04-01T00:00:00Z"))).toBe("2027-28");
    expect(invoiceNumber(42, new Date("2026-12-12T00:00:00Z"))).toBe("INV/2026-27/000042");
  });

  it("intra-state GST splits CGST/SGST exactly, odd paise to CGST", () => {
    const invoice = buildInvoiceData({
      sequence: 1,
      issuedAt: new Date("2026-12-12T00:00:00Z"),
      periodStart: new Date("2026-12-07T00:00:00Z"),
      periodEnd: new Date("2026-12-14T00:00:00Z"),
      commissionPaise: 9600n,
      gstOnCommissionPaise: 1729n, // odd
      intraState: true,
      orderCount: 3,
    });
    expect(invoice.cgstPaise).toBe(865n);
    expect(invoice.sgstPaise).toBe(864n);
    expect(invoice.igstPaise).toBe(0n);
    expect(invoice.totalPaise).toBe(9600n + 1729n);
    expect(invoice.lineItems.reduce((s, li) => s + li.amountPaise, 0n)).toBe(invoice.totalPaise);
  });

  it("inter-state GST is all IGST", () => {
    const invoice = buildInvoiceData({
      sequence: 2,
      issuedAt: new Date("2026-12-12T00:00:00Z"),
      periodStart: new Date("2026-12-07T00:00:00Z"),
      periodEnd: new Date("2026-12-14T00:00:00Z"),
      commissionPaise: 10000n,
      gstOnCommissionPaise: 1800n,
      intraState: false,
      orderCount: 1,
    });
    expect(invoice.igstPaise).toBe(1800n);
    expect(invoice.cgstPaise + invoice.sgstPaise).toBe(0n);
  });
});

describe("reconcile", () => {
  const clean = {
    orders: [{ id: "o1", status: "DELIVERED", totalAmountPaise: 104000n }],
    payments: [
      { id: "pay1", orderId: "o1", amountPaise: 104000n, status: "SUCCESS", method: "UPI" },
    ],
    settlements: [{ id: "s1", status: "PAID", netPayablePaise: 91672n }],
    payouts: [{ id: "po1", settlementId: "s1", amountPaise: 91672n, status: "PAID" }],
    ledgerEntries: [
      { settlementId: "s1", direction: "DEBIT", amountPaise: 104000n },
      { settlementId: "s1", direction: "CREDIT", amountPaise: 104000n },
    ],
  };

  it("clean books report ok with totals", () => {
    const report = reconcile(clean);
    expect(report.ok).toBe(true);
    expect(report.mismatches).toEqual([]);
    expect(report.totals.successPaymentTotalPaise).toBe(104000n);
    expect(report.totals.paidPayoutTotalPaise).toBe(91672n);
  });

  it("flags delivered order without payment, but not COD", () => {
    const report = reconcile({
      orders: [
        { id: "o1", status: "DELIVERED", totalAmountPaise: 10000n },
        { id: "o2", status: "DELIVERED", totalAmountPaise: 20000n },
      ],
      payments: [
        { id: "pay2", orderId: "o2", amountPaise: 20000n, status: "PENDING", method: "COD" },
      ],
    });
    expect(report.mismatches.map((m) => m.type)).toEqual([
      "DELIVERED_ORDER_WITHOUT_SUCCESS_PAYMENT",
    ]);
    expect(report.mismatches[0].referenceId).toBe("o1");
  });

  it("flags amount mismatch, duplicate payment, orphan payment", () => {
    const report = reconcile({
      orders: [{ id: "o1", status: "DELIVERED", totalAmountPaise: 10000n }],
      payments: [
        { id: "pay1", orderId: "o1", amountPaise: 9000n, status: "SUCCESS", method: "UPI" },
        { id: "pay2", orderId: "o1", amountPaise: 10000n, status: "SUCCESS", method: "UPI" },
        { id: "pay3", orderId: "ghost", amountPaise: 500n, status: "SUCCESS", method: "UPI" },
      ],
    });
    const types = report.mismatches.map((m) => m.type);
    expect(types).toContain("PAYMENT_AMOUNT_MISMATCH");
    expect(types).toContain("DUPLICATE_SUCCESS_PAYMENT");
    expect(types).toContain("PAYMENT_WITHOUT_ORDER");
    const mismatch = report.mismatches.find((m) => m.type === "PAYMENT_AMOUNT_MISMATCH");
    expect(mismatch?.diffPaise).toBe(-1000n);
  });

  it("flags paid settlement without payout, payout amount mismatch, ledger imbalance", () => {
    const report = reconcile({
      orders: [],
      payments: [],
      settlements: [
        { id: "s1", status: "PAID", netPayablePaise: 50000n },
        { id: "s2", status: "PAID", netPayablePaise: 30000n },
      ],
      payouts: [{ id: "po2", settlementId: "s2", amountPaise: 29900n, status: "PAID" }],
      ledgerEntries: [
        { settlementId: "s1", direction: "DEBIT", amountPaise: 60000n },
        { settlementId: "s1", direction: "CREDIT", amountPaise: 59000n },
      ],
    });
    const types = report.mismatches.map((m) => m.type);
    expect(types).toContain("PAID_SETTLEMENT_WITHOUT_PAYOUT");
    expect(types).toContain("PAYOUT_AMOUNT_MISMATCH");
    expect(types).toContain("SETTLEMENT_LEDGER_IMBALANCE");
    expect(report.ok).toBe(false);
  });
});
