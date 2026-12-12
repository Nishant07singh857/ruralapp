import { describe, expect, it } from "vitest";
import {
  allocateDeposit,
  codOutstandingPaise,
  computePayout,
  initialCodStatus,
  isCodMismatch,
  periodKey,
  summarizeCod,
  summarizeEarnings,
  type CodEntry,
} from "@/lib/delivery-payout";

describe("computePayout", () => {
  it("base fee only within included km, no COD", () => {
    const p = computePayout({ distanceKm: 1.5 });
    expect(p.baseFeePaise).toBe(3000n);
    expect(p.distanceFeePaise).toBe(0n);
    expect(p.codHandlingPaise).toBe(0n);
    expect(p.totalPaise).toBe(3000n);
  });

  it("distance fee past included km, integer paise", () => {
    // 7 km - 2 included = 5 billable km * 800 paise = 4000
    const p = computePayout({ distanceKm: 7 });
    expect(p.billableKm).toBe(5);
    expect(p.distanceFeePaise).toBe(4000n);
    expect(p.totalPaise).toBe(7000n);
  });

  it("fractional km rounds half-up to nearest paise", () => {
    // 2.333 km -> billable 0.33 (distance rounded to 2dp first) * 800 = 264
    const p = computePayout({ distanceKm: 2.333 });
    expect(p.distanceKm).toBe(2.33);
    expect(p.distanceFeePaise).toBe(264n);
  });

  it("COD handling fee only when cash actually collected", () => {
    expect(computePayout({ distanceKm: 1, isCod: true, codCollectedPaise: 50000n }).codHandlingPaise).toBe(500n);
    expect(computePayout({ distanceKm: 1, isCod: true, codCollectedPaise: 0n }).codHandlingPaise).toBe(0n);
    expect(computePayout({ distanceKm: 1, isCod: false, codCollectedPaise: 50000n }).codHandlingPaise).toBe(0n);
  });

  it("missing geo pays base only, distance null (never invented)", () => {
    const p = computePayout({ distanceKm: null, isCod: true, codCollectedPaise: 100n });
    expect(p.distanceKm).toBeNull();
    expect(p.distanceFeePaise).toBe(0n);
    expect(p.totalPaise).toBe(3500n);
  });

  it("custom config respected", () => {
    const p = computePayout(
      { distanceKm: 10, isCod: true, codCollectedPaise: 1n },
      { baseFeePaise: 5000n, perKmPaise: 1000n, includedKm: 0, codHandlingPaise: 1000n },
    );
    expect(p.totalPaise).toBe(5000n + 10000n + 1000n);
  });
});

function cod(partial: Partial<CodEntry> & { id: string }): CodEntry {
  return {
    expectedPaise: 50000n,
    collectedPaise: 50000n,
    depositedPaise: 0n,
    status: "OPEN",
    createdAt: new Date("2026-12-10T10:00:00Z"),
    ...partial,
  };
}

describe("COD reconciliation", () => {
  it("mismatch detection both directions", () => {
    expect(isCodMismatch(cod({ id: "a" }))).toBe(false);
    expect(isCodMismatch(cod({ id: "b", collectedPaise: 49000n }))).toBe(true);
    expect(isCodMismatch(cod({ id: "c", collectedPaise: 51000n }))).toBe(true);
    expect(initialCodStatus(50000n, 50000n)).toBe("OPEN");
    expect(initialCodStatus(50000n, 49000n)).toBe("MISMATCH");
  });

  it("outstanding never negative; settled rows excluded from summary outstanding", () => {
    expect(codOutstandingPaise(cod({ id: "a", depositedPaise: 60000n }))).toBe(0n);
    const summary = summarizeCod([
      cod({ id: "a", depositedPaise: 20000n }),
      cod({ id: "b", status: "SETTLED", depositedPaise: 50000n }),
      cod({ id: "c", collectedPaise: 45000n, status: "MISMATCH" }),
    ]);
    expect(summary.outstandingPaise).toBe(30000n + 45000n);
    expect(summary.mismatchCount).toBe(1);
    expect(summary.mismatchPaise).toBe(-5000n);
    expect(summary.openCount).toBe(2);
  });

  it("deposit allocates FIFO with partial + unallocated remainder", () => {
    const rows = [
      cod({ id: "newer", createdAt: new Date("2026-12-11T10:00:00Z") }),
      cod({ id: "older", createdAt: new Date("2026-12-10T10:00:00Z") }),
    ];
    const { allocations, unallocatedPaise } = allocateDeposit(rows, 70000n);
    expect(allocations.map((a) => a.id)).toEqual(["older", "newer"]);
    expect(allocations[0]).toMatchObject({ appliedPaise: 50000n, newStatus: "DEPOSITED" });
    expect(allocations[1]).toMatchObject({ appliedPaise: 20000n, newStatus: "PARTIALLY_DEPOSITED" });
    expect(unallocatedPaise).toBe(0n);

    const over = allocateDeposit(rows, 150000n);
    expect(over.unallocatedPaise).toBe(50000n);
  });

  it("mismatch rows stay MISMATCH even when fully deposited; settled rows skipped", () => {
    const rows = [
      cod({ id: "m", collectedPaise: 45000n, status: "MISMATCH" }),
      cod({ id: "s", status: "SETTLED", depositedPaise: 50000n }),
    ];
    const { allocations } = allocateDeposit(rows, 45000n);
    expect(allocations).toHaveLength(1);
    expect(allocations[0].newStatus).toBe("MISMATCH");
  });

  it("zero/negative deposit allocates nothing", () => {
    expect(allocateDeposit([cod({ id: "a" })], 0n).allocations).toEqual([]);
  });
});

describe("summarizeEarnings", () => {
  const now = new Date("2026-12-12T15:00:00");
  it("buckets today/week/month/lifetime, pending vs paid, VOID excluded", () => {
    const s = summarizeEarnings(
      [
        { totalPaise: 3000n, status: "PENDING", createdAt: new Date("2026-12-12T09:00:00") },
        { totalPaise: 4000n, status: "PAID", createdAt: new Date("2026-12-10T09:00:00") },
        { totalPaise: 5000n, status: "APPROVED", createdAt: new Date("2026-12-01T09:00:00") },
        { totalPaise: 6000n, status: "PAID", createdAt: new Date("2026-11-20T09:00:00") },
        { totalPaise: 9999n, status: "VOID", createdAt: new Date("2026-12-12T10:00:00") },
      ],
      now,
    );
    expect(s.todayPaise).toBe(3000n);
    expect(s.last7DaysPaise).toBe(7000n);
    expect(s.thisMonthPaise).toBe(12000n);
    expect(s.lifetimePaise).toBe(18000n);
    expect(s.pendingPaise).toBe(8000n);
    expect(s.paidPaise).toBe(10000n);
    expect(s.deliveries).toBe(4);
  });

  it("periodKey formats YYYY-MM", () => {
    expect(periodKey(new Date(2026, 11, 12))).toBe("2026-12");
    expect(periodKey(new Date(2027, 0, 3))).toBe("2027-01");
  });
});
