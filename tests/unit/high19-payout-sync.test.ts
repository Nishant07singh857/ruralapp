import { describe, expect, it } from 'vitest'
import { syncProcessingPayouts } from '@/lib/settlement'

// HIGH 19 residual: stuck PROCESSING payouts must be reconciled against
// the provider — terminal failure reverses the ledger debit, processed
// settles, fetch errors leave the payout untouched.

function fakeDb(payouts: any[]) {
  const ledger: any[] = []
  const settlements: any[] = []
  const db: any = {
    payout: {
      findMany: async () => payouts.filter((p) => p.status === 'PROCESSING' && p.providerRef),
      findUnique: async ({ where }: any) => payouts.find((x) => x.id === where.id) ?? null,
      update: async ({ where, data }: any) => {
        const p = payouts.find((x) => x.id === where.id)
        Object.assign(p, data)
        return p
      },
      updateMany: async ({ where, data }: any) => {
        const p = payouts.find((x) => x.id === where.id)
        if (!p) return { count: 0 }
        const want = where.status
        const okStatus =
          want === undefined ||
          (typeof want === 'string' ? p.status === want : want.in?.includes(p.status))
        if (!okStatus) return { count: 0 }
        Object.assign(p, data)
        return { count: 1 }
      },
    },
    settlement: {
      update: async ({ where, data }: any) => {
        settlements.push({ id: where.id, ...data })
        return { id: where.id, ...data }
      },
      updateMany: async ({ where, data }: any) => {
        settlements.push({ id: where.id, ...data })
        return { count: 1 }
      },
    },
    payoutLedgerEntry: {
      findMany: async ({ where }: any) => ledger.filter((e) => e.payoutId === where.payoutId),
      createMany: async ({ data }: any) => {
        ledger.push(...data)
        return { count: data.length }
      },
    },
    $transaction: async (fn: any) => fn(db),
  }
  return { db, ledger, settlements }
}

const base = {
  settlementId: 's1',
  pharmacyId: 'ph1',
  amountPaise: 10000n,
  status: 'PROCESSING',
}

describe('syncProcessingPayouts', () => {
  it('processed -> PAID + settlement PAID + ledger debit', async () => {
    const payouts = [{ ...base, id: 'p1', providerRef: 'pout_1' }]
    const { db, ledger, settlements } = fakeDb(payouts)
    const r = await syncProcessingPayouts(db, {
      fetchPayout: async (id) => ({ id, status: 'processed' }),
    })
    expect(r).toMatchObject({ checked: 1, paid: 1, failed: 0, errors: 0 })
    expect(payouts[0].status).toBe('PAID')
    expect(settlements).toEqual([{ id: 's1', status: 'PAID' }])
    expect(ledger.length).toBeGreaterThan(0)
  })

  it('reversed -> REVERSED with debit reversed (net zero)', async () => {
    const payouts = [{ ...base, id: 'p1', providerRef: 'pout_1' }]
    const { db, ledger } = fakeDb(payouts)
    // Seed the PROCESSING debit first via a processing sync.
    await syncProcessingPayouts(db, {
      fetchPayout: async (id) => ({ id, status: 'processing' }),
    })
    const debit = ledger.filter((e) => e.account === 'PHARMACY_PAYABLE').reduce(
      (sum, e) => sum + (e.direction === 'DEBIT' ? BigInt(e.amountPaise) : -BigInt(e.amountPaise)),
      0n,
    )
    expect(debit).not.toBe(0n)
    const r = await syncProcessingPayouts(db, {
      fetchPayout: async (id) => ({ id, status: 'reversed' }),
    })
    expect(r).toMatchObject({ checked: 1, failed: 1 })
    expect(payouts[0].status).toBe('REVERSED')
    const net = ledger.filter((e) => e.account === 'PHARMACY_PAYABLE').reduce(
      (sum, e) => sum + (e.direction === 'DEBIT' ? BigInt(e.amountPaise) : -BigInt(e.amountPaise)),
      0n,
    )
    expect(net).toBe(0n)
  })

  it('fetch error / id mismatch leaves payout PROCESSING, counted as error', async () => {
    const payouts = [
      { ...base, id: 'p1', providerRef: 'pout_1' },
      { ...base, id: 'p2', providerRef: 'pout_2', settlementId: 's2' },
    ]
    const { db } = fakeDb(payouts)
    const r = await syncProcessingPayouts(db, {
      fetchPayout: async (id) => {
        if (id === 'pout_1') throw new Error('provider down')
        return { id: 'pout_OTHER', status: 'processed' }
      },
    })
    expect(r).toMatchObject({ checked: 2, paid: 0, errors: 2 })
    expect(payouts.every((p) => p.status === 'PROCESSING')).toBe(true)
  })
})
