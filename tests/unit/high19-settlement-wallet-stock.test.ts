import { describe, it, expect } from "vitest";
import {
  computeSettlement,
  refundPaiseForPaymentTransactions,
  buildPayoutLedgerEntries,
  buildPayoutReversalLedgerEntries,
  payoutLedgerAdjustmentEntries,
  accountBalancePaise,
  recordPayoutFailure,
  applyPayoutProviderStatus,
} from "@/lib/settlement";
import { creditWallet, debitWallet, WalletIdempotencyConflict } from "@/lib/wallet";
import {
  reserveStock,
  releaseStock,
  expireStaleReservations,
  expireStaleInventoryHolds,
  inventoryHoldStateForOrder,
  activeReservedQuantity,
  availableFromBatchStock,
  assertPositiveStockQuantity,
} from "@/lib/stock";

// HIGH item 19: settlement refunds, payout ledger reversal, wallet
// idempotency binding, negative stock qty, hold expiry/release.
// All DB access is faked in-memory — no real DB/vendors.

describe("settlement refundPaise actually counted", () => {
  it("partial refund reduces net payable (not gross-in-full)", () => {
    const base = computeSettlement({
      pharmacyId: "ph1",
      orders: [{ orderId: "o1", grossPaise: 100000n, deliveryFeePaise: 3000n }],
    });
    const refunded = computeSettlement({
      pharmacyId: "ph1",
      orders: [{ orderId: "o1", grossPaise: 100000n, deliveryFeePaise: 3000n, refundPaise: 40000n }],
    });
    expect(refunded.refundPaise).toBe(40000n);
    expect(refunded.lines[0].refundPaise).toBe(40000n);
    expect(base.netPayablePaise - refunded.netPayablePaise).toBe(40000n);
  });

  it("refundPaiseForPaymentTransactions: SUCCESS only, deduped by gatewayRef", () => {
    const total = refundPaiseForPaymentTransactions([
      { type: "REFUND", status: "SUCCESS", amountPaise: 40000n, gatewayRef: "rfnd_1" },
      // webhook duplicate of the same gateway refund — counted once
      { type: "REFUND", status: "SUCCESS", amountPaise: 40000n, gatewayRef: "rfnd_1" },
      { type: "REFUND", status: "PENDING", amountPaise: 10000n, gatewayRef: "rfnd_2" },
      { type: "REFUND", status: "FAILED", amountPaise: 5000n, gatewayRef: "rfnd_3" },
      { type: "REFUND", status: "SUCCESS", amountPaise: 7000n, gatewayRef: "wallet:tx9" },
      { type: "CAPTURE", status: "SUCCESS", amountPaise: 99999n, gatewayRef: "pay_1" },
    ]);
    expect(total).toBe(47000n);
    expect(refundPaiseForPaymentTransactions(null)).toBe(0n);
    expect(() => refundPaiseForPaymentTransactions([
      { type: "REFUND", status: "SUCCESS", amountPaise: -1n },
    ])).toThrow(/negative/);
  });

  it("negative refund/delivery/item amounts are rejected", () => {
    expect(() => computeSettlement({
      pharmacyId: "ph1", orders: [{ orderId: "o1", grossPaise: 100n, refundPaise: -5n }],
    })).toThrow(/refundPaise negative/);
    expect(() => computeSettlement({
      pharmacyId: "ph1", orders: [{ orderId: "o1", grossPaise: 100n, deliveryFeePaise: -5n }],
    })).toThrow(/deliveryFeePaise negative/);
  });
});

describe("payout ledger reversal on failure", () => {
  it("reversal entries restore PHARMACY_PAYABLE exactly", () => {
    const debit = buildPayoutLedgerEntries(50000n, "pay1");
    const reversal = buildPayoutReversalLedgerEntries(50000n, "pay1");
    expect(accountBalancePaise(debit, "PHARMACY_PAYABLE")).toBe(-50000n);
    expect(accountBalancePaise([...debit, ...reversal], "PHARMACY_PAYABLE")).toBe(0n);
    expect(accountBalancePaise([...debit, ...reversal], "PAYOUT_CLEARING")).toBe(0n);
  });

  it("adjustment is idempotent and re-debits after a reversal (retry success)", () => {
    const debit = buildPayoutLedgerEntries(50000n, "pay1");
    // Already debited, want debited -> nothing. Want 0 -> reversal.
    expect(payoutLedgerAdjustmentEntries(debit, 50000n, "pay1", 50000n)).toEqual([]);
    const reversal = payoutLedgerAdjustmentEntries(debit, 50000n, "pay1", 0n);
    expect(reversal).toHaveLength(2);
    // After reversal, retry success debits again; failure again is a no-op.
    const all = [...debit, ...reversal];
    expect(payoutLedgerAdjustmentEntries(all, 50000n, "pay1", 50000n)).toHaveLength(2);
    expect(payoutLedgerAdjustmentEntries(all, 50000n, "pay1", 0n)).toEqual([]);
    expect(() => payoutLedgerAdjustmentEntries(
      [{ account: "PHARMACY_PAYABLE", direction: "DEBIT", amountPaise: 1n }],
      50000n, "pay1", 0n,
    )).toThrow(/cannot move/);
  });

  function fakePayoutDb() {
    const state = {
      payout: {
        id: "pay1", settlementId: "set1", pharmacyId: "ph1",
        amountPaise: 50000n, status: "PROCESSING", providerRef: "pout_1",
      } as any,
      settlement: { id: "set1", status: "APPROVED" } as any,
      entries: buildPayoutLedgerEntries(50000n, "pay1").map((e) => ({ ...e, payoutId: "pay1" })) as any[],
    };
    const casUpdate = (row: any) => async ({ where, data }: any) => {
      const want = where?.status;
      const okStatus =
        want === undefined ||
        (typeof want === "string" ? row.status === want : want.in?.includes(row.status));
      if (!okStatus) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    };
    const tx = {
      payout: {
        findUnique: async () => state.payout,
        update: async ({ data }: any) => Object.assign(state.payout, data),
        updateMany: casUpdate(state.payout),
      },
      settlement: {
        update: async ({ data }: any) => Object.assign(state.settlement, data),
        updateMany: casUpdate(state.settlement),
      },
      payoutLedgerEntry: {
        findMany: async () => state.entries,
        createMany: async ({ data }: any) => { state.entries.push(...data); },
      },
    };
    const db = { $transaction: async (fn: any) => fn(tx) };
    return { db, state };
  }

  it("recordPayoutFailure reverses the PROCESSING debit, idempotently", async () => {
    const { db, state } = fakePayoutDb();
    await recordPayoutFailure(db, { payout: state.payout, reason: "bank rejected" });
    expect(state.payout.status).toBe("FAILED");
    expect(accountBalancePaise(state.entries, "PHARMACY_PAYABLE")).toBe(0n);
    const count = state.entries.length;
    await recordPayoutFailure(db, { payout: state.payout, reason: "again" });
    expect(state.entries.length).toBe(count); // no double reversal
  });

  it("provider rejected/reversed -> FAILED/REVERSED + reversal, never PROCESSING", async () => {
    for (const [providerStatus, expected] of [["rejected", "FAILED"], ["reversed", "REVERSED"], ["failed", "FAILED"]] as const) {
      const { db, state } = fakePayoutDb();
      const r = await applyPayoutProviderStatus(db, { payout: state.payout, providerStatus });
      expect(r.outcome).toBe("FAILED");
      expect(state.payout.status).toBe(expected);
      expect(accountBalancePaise(state.entries, "PHARMACY_PAYABLE")).toBe(0n);
    }
  });

  it("processed -> PAID + settlement PAID; unknown status writes no debit", async () => {
    const a = fakePayoutDb();
    a.state.entries = [];
    const r = await applyPayoutProviderStatus(a.db, { payout: a.state.payout, providerStatus: "processed" });
    expect(r.outcome).toBe("PAID");
    expect(a.state.settlement.status).toBe("PAID");
    expect(accountBalancePaise(a.state.entries, "PHARMACY_PAYABLE")).toBe(-50000n);

    const b = fakePayoutDb();
    b.state.entries = [];
    const r2 = await applyPayoutProviderStatus(b.db, { payout: b.state.payout, providerStatus: "some-new-status" });
    expect(r2.outcome).toBe("UNKNOWN");
    expect(b.state.payout.status).toBe("PROCESSING");
    expect(b.state.entries).toEqual([]);
  });
});

// --- wallet fake tx ---
function fakeWalletTx() {
  const state = {
    wallet: { id: "w1", userId: "u1", balancePaise: 100000n, status: "ACTIVE" } as any,
    txs: [] as any[],
  };
  const tx = {
    walletTransaction: {
      findUnique: async ({ where }: any) =>
        state.txs.find((t) => t.idempotencyKey === where.idempotencyKey) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `tx${state.txs.length + 1}`, ...data };
        state.txs.push(row);
        return row;
      },
    },
    wallet: {
      upsert: async () => state.wallet,
      findUnique: async ({ where }: any) => (where.userId === state.wallet.userId ? state.wallet : null),
      update: async ({ data }: any) => Object.assign(state.wallet, data),
    },
    $queryRaw: async () => [state.wallet],
  };
  return { tx, state };
}

describe("wallet idempotency binds amount + type + wallet", () => {
  it("exact replay returns the same movement", async () => {
    const { tx, state } = fakeWalletTx();
    const first = await creditWallet({ userId: "u1", amountPaise: 100n, idempotencyKey: "k1" }, tx);
    const replay = await creditWallet({ userId: "u1", amountPaise: 100n, idempotencyKey: "k1" }, tx);
    expect(first.idempotentReplay).toBe(false);
    expect(replay.idempotentReplay).toBe(true);
    expect(state.txs).toHaveLength(1);
    expect(state.wallet.balancePaise).toBe(100100n);
  });

  it("₹1 credit then ₹10k debit under same key is an error, not success", async () => {
    const { tx, state } = fakeWalletTx();
    await creditWallet({ userId: "u1", amountPaise: 100n, idempotencyKey: "k2" }, tx);
    await expect(
      debitWallet({ userId: "u1", amountPaise: 1000000n, idempotencyKey: "k2" }, tx),
    ).rejects.toBeInstanceOf(WalletIdempotencyConflict);
    expect(state.txs).toHaveLength(1);
    expect(state.wallet.balancePaise).toBe(100100n); // debit never happened, and was not faked
  });

  it("same amount, different type conflicts; different user conflicts", async () => {
    const { tx } = fakeWalletTx();
    await creditWallet({ userId: "u1", amountPaise: 500n, idempotencyKey: "k3", type: "CREDIT" }, tx);
    await expect(
      creditWallet({ userId: "u1", amountPaise: 500n, idempotencyKey: "k3", type: "REFUND" }, tx),
    ).rejects.toBeInstanceOf(WalletIdempotencyConflict);
    await expect(
      creditWallet({ userId: "u2", amountPaise: 500n, idempotencyKey: "k3" }, tx),
    ).rejects.toBeInstanceOf(WalletIdempotencyConflict);
    await expect(
      debitWallet({ userId: "u1", amountPaise: 500n, idempotencyKey: "k3" }, tx),
    ).rejects.toBeInstanceOf(WalletIdempotencyConflict);
  });
});

describe("stock negative quantity rejected everywhere", () => {
  it("assertPositiveStockQuantity", () => {
    expect(assertPositiveStockQuantity(3)).toBe(3);
    for (const q of [0, -1, -100, 1.5, NaN, "2" as any, undefined as any]) {
      expect(() => assertPositiveStockQuantity(q)).toThrow(RangeError);
    }
  });

  it("reserveStock rejects negative/fractional qty before any write", async () => {
    let writes = 0;
    const tx = new Proxy({}, { get: () => { writes++; throw new Error("tx touched"); } });
    for (const quantity of [-5, 0, 2.5]) {
      await expect(reserveStock(tx, {
        pharmacyId: "ph1", orderId: "o1",
        items: [{ medicineId: "m1", medicineName: "Med", quantity }],
      })).rejects.toThrow(RangeError);
    }
    expect(writes).toBe(0);
  });

  it("releaseStock rejects a corrupt negative reservation/hold before mutating", async () => {
    const tx = {
      stockReservation: {
        findMany: async () => [{ id: "r1", quantity: -3, pharmacyStockId: "s1", pharmacyStock: { pharmacyId: "ph1" } }],
        updateMany: async () => { throw new Error("mutated"); },
      },
      auditLog: { findMany: async () => [] },
    };
    await expect(releaseStock(tx, { orderId: "o1" })).rejects.toThrow(RangeError);
  });
});

describe("inventory / StockReservation holds expire and release", () => {
  const NOW = new Date("2026-12-16T12:00:00Z");
  const past = new Date(NOW.getTime() - 1000);
  const future = new Date(NOW.getTime() + 3600_000);

  it("expiry check on read: expired reservations do not count as reserved", () => {
    const reservations = [
      { quantity: 4, status: "ACTIVE", expiresAt: past },
      { quantity: 3, status: "ACTIVE", expiresAt: future },
      { quantity: 2, status: "RELEASED", expiresAt: future },
    ];
    expect(activeReservedQuantity(reservations, NOW)).toBe(3);
    expect(availableFromBatchStock({ quantity: 10 }, reservations, NOW)).toBe(7);
  });

  function fakeHoldDb() {
    const state = {
      inventory: { id: "inv1", pharmacyId: "ph1", medicineId: "m1", quantity: 6 } as any,
      audit: [{
        id: "a1", action: "STOCK_RESERVED", resourceType: "Order", resourceId: "o1",
        createdAt: past,
        metadata: JSON.stringify({
          inventoryHolds: [{ inventoryId: "inv1", medicineId: "m1", quantity: 4 }],
          expiresAt: past.toISOString(),
        }),
      }] as any[],
      reservations: [] as any[],
    };
    const makeTx = () => ({
      stockReservation: {
        findMany: async ({ where }: any) =>
          state.reservations.filter((r) =>
            (!where?.orderId || r.orderId === where.orderId) &&
            (!where?.status || r.status === where.status)),
        updateMany: async ({ where, data }: any) => {
          const r = state.reservations.find((x) => x.id === where.id && x.status === where.status);
          if (!r) return { count: 0 };
          Object.assign(r, data);
          return { count: 1 };
        },
      },
      inventory: {
        findUnique: async () => state.inventory,
        update: async ({ data }: any) => Object.assign(state.inventory, data),
      },
      inventoryTransaction: { create: async () => ({}) },
      auditLog: {
        findMany: async ({ where }: any) =>
          state.audit.filter((a) =>
            (!where?.action || (Array.isArray(where.action?.in) ? where.action.in.includes(a.action) : a.action === where.action)) &&
            (!where?.resourceId || a.resourceId === where.resourceId)),
        create: async ({ data }: any) => {
          const row = { id: `a${state.audit.length + 1}`, createdAt: NOW, ...data };
          state.audit.push(row);
          return row;
        },
      },
      $executeRaw: async () => 1,
    });
    const db: any = {
      ...makeTx(),
      $transaction: async (fn: any) => fn(makeTx()),
    };
    // expireStaleReservations queries distinct orderIds on db directly
    db.stockReservation.findMany = async ({ where }: any) => {
      if (where?.expiresAt) {
        return state.reservations
          .filter((r) => r.status === "ACTIVE" && r.expiresAt <= NOW)
          .map((r) => ({ orderId: r.orderId }));
      }
      return makeTx().stockReservation.findMany({ where });
    };
    db.auditLog.findMany = async ({ where, take, cursor, skip }: any) => {
      let rows = state.audit.filter((a) => a.action === where.action);
      if (cursor) rows = rows.slice(rows.findIndex((a) => a.id === cursor.id) + (skip ?? 0));
      return rows.slice(0, take ?? rows.length);
    };
    return { db, state, makeTx };
  }

  it("inventory hold state reports expiry; sweep releases qty back, idempotently", async () => {
    const { db, state, makeTx } = fakeHoldDb();
    const holdState = await inventoryHoldStateForOrder(makeTx(), "o1", NOW);
    expect(holdState.expired).toBe(true);
    expect(holdState.holds).toHaveLength(1);

    const released = await expireStaleInventoryHolds(db, NOW);
    expect(released).toBe(1);
    expect(state.inventory.quantity).toBe(10); // 6 + 4 returned
    // Second sweep: nothing left to release, no double credit.
    expect(await expireStaleInventoryHolds(db, NOW)).toBe(0);
    expect(state.inventory.quantity).toBe(10);
  });

  it("unexpired inventory hold is not swept", async () => {
    const { db, state } = fakeHoldDb();
    state.audit[0].metadata = JSON.stringify({
      inventoryHolds: [{ inventoryId: "inv1", medicineId: "m1", quantity: 4 }],
      expiresAt: future.toISOString(),
    });
    expect(await expireStaleInventoryHolds(db, NOW)).toBe(0);
    expect(state.inventory.quantity).toBe(6);
  });

  it("expireStaleReservations releases expired batch reservations", async () => {
    const { db, state } = fakeHoldDb();
    state.audit = [];
    state.reservations = [{
      id: "r1", orderId: "o2", pharmacyStockId: "s1", quantity: 5,
      status: "ACTIVE", expiresAt: past, pharmacyStock: { pharmacyId: "ph1" },
    }];
    const released = await expireStaleReservations(db, NOW);
    expect(released).toBe(1);
    expect(state.reservations[0].status).toBe("EXPIRED");
    expect(await expireStaleReservations(db, NOW)).toBe(0);
  });
});
