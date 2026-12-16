import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  buildCheckoutPlan,
  checkoutSignature,
  couponTargetGroup,
  pharmacyOrderKey,
  runCheckoutOrders,
  type CheckoutGroupInput,
} from '@/lib/checkout-plan'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

const groups: CheckoutGroupInput[] = [
  {
    pharmacyId: 'pharmA',
    pharmacyName: 'A',
    items: [{ medicineId: 'm1', medicineName: 'Paracetamol', quantity: 2, pricePaise: 5000 }],
  },
  {
    pharmacyId: 'pharmB',
    pharmacyName: 'B',
    items: [{ medicineId: 'm2', medicineName: 'Cetirizine', quantity: 1, pricePaise: 30000 }],
  },
]

describe('HIGH-20 displayed total = sum of per-pharmacy orders', () => {
  it('delivery/platform/GST charged per pharmacy, not once', () => {
    const plan = buildCheckoutPlan(groups, { fulfilmentType: 'DELIVERY', checkoutKey: 'nonce1' })
    // A: 10000 + 3000 + 1000 + 500 GST; B: 30000 + 3000 + 1000 + 1500 GST
    expect(plan.orders.map((o) => o.totalPaise)).toEqual([14500, 35500])
    expect(plan.deliveryFeePaise).toBe(6000)
    expect(plan.platformFeePaise).toBe(2000)
    expect(plan.gstPaise).toBe(2000)
    expect(plan.totalPaise).toBe(50000)
    expect(plan.totalPaise).toBe(plan.orders.reduce((s, o) => s + o.totalPaise, 0))
  })
  it('pickup: no delivery fee on any order, platform+GST still per order', () => {
    const plan = buildCheckoutPlan(groups, { fulfilmentType: 'PICKUP', checkoutKey: 'nonce1' })
    expect(plan.deliveryFeePaise).toBe(0)
    expect(plan.orders.map((o) => o.totalPaise)).toEqual([11500, 32500])
  })
  it('single pharmacy total matches legacy single-order math', () => {
    const plan = buildCheckoutPlan([groups[0]], { fulfilmentType: 'DELIVERY', checkoutKey: 'n' })
    expect(plan.totalPaise).toBe(10000 + 3000 + 1000 + 500)
  })
})

describe('HIGH-20 coupon: single redemption, single allocation', () => {
  it('discount allocated only to largest-subtotal pharmacy', () => {
    const plan = buildCheckoutPlan(groups, {
      fulfilmentType: 'DELIVERY',
      checkoutKey: 'nonce1',
      couponDiscountPaise: 4000,
    })
    expect(couponTargetGroup(groups)?.pharmacyId).toBe('pharmB')
    expect(plan.couponPharmacyId).toBe('pharmB')
    expect(plan.couponGroupSubtotalPaise).toBe(30000)
    expect(plan.orders.map((o) => o.discountPaise)).toEqual([0, 4000])
    expect(plan.discountPaise).toBe(4000)
    expect(plan.totalPaise).toBe(50000 - 4000)
  })
  it('discount capped at allocated order medicine+delivery (server mirror)', () => {
    const plan = buildCheckoutPlan([groups[0]], {
      fulfilmentType: 'DELIVERY',
      checkoutKey: 'n',
      couponDiscountPaise: 999999,
    })
    expect(plan.discountPaise).toBe(10000 + 3000)
    expect(plan.totalPaise).toBe(1000 + 500) // platform + GST remain
  })
})

describe('HIGH-20 idempotency keys', () => {
  it('stable for same checkout+items, distinct per pharmacy', () => {
    const a = buildCheckoutPlan(groups, { fulfilmentType: 'DELIVERY', checkoutKey: 'nonce1' })
    const b = buildCheckoutPlan(groups, { fulfilmentType: 'DELIVERY', checkoutKey: 'nonce1' })
    expect(a.orders.map((o) => o.idempotencyKey)).toEqual(b.orders.map((o) => o.idempotencyKey))
    expect(new Set(a.orders.map((o) => o.idempotencyKey)).size).toBe(2)
  })
  it('removing a succeeded pharmacy does not change remaining keys (partial retry replays)', () => {
    const full = buildCheckoutPlan(groups, { fulfilmentType: 'DELIVERY', checkoutKey: 'nonce1' })
    const remainingOnly = buildCheckoutPlan([groups[1]], {
      fulfilmentType: 'DELIVERY',
      checkoutKey: 'nonce1',
    })
    expect(remainingOnly.orders[0].idempotencyKey).toBe(full.orders[1].idempotencyKey)
  })
  it('editing qty/price or a new checkout nonce mints a new key (no stale replay)', () => {
    const base = pharmacyOrderKey('nonce1', groups[0], 'DELIVERY', false)
    const edited = pharmacyOrderKey(
      'nonce1',
      { ...groups[0], items: [{ ...groups[0].items[0], quantity: 3 }] },
      'DELIVERY',
      false,
    )
    expect(edited).not.toBe(base)
    expect(pharmacyOrderKey('nonce2', groups[0], 'DELIVERY', false)).not.toBe(base)
    expect(checkoutSignature(groups, 'DELIVERY', 'SAVE10')).not.toBe(
      checkoutSignature(groups, 'DELIVERY', null),
    )
  })
})

describe('HIGH-20 partial-failure safe retry / offline enqueue', () => {
  const builds = [
    { pharmacyId: 'pharmA', idempotencyKey: 'kA' },
    { pharmacyId: 'pharmB', idempotencyKey: 'kB' },
    { pharmacyId: 'pharmC', idempotencyKey: 'kC' },
  ]
  it('sequential: failure stops, succeeded never re-posted or enqueued', async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce({ order: { id: 'oA' } })
      .mockRejectedValueOnce(Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }))
    const enqueue = vi.fn().mockResolvedValue(undefined)
    const run = await runCheckoutOrders(builds, {
      post,
      enqueue,
      shouldEnqueue: (e: any) => e?.code === 'NETWORK_ERROR',
    })
    expect(post).toHaveBeenCalledTimes(2) // C never attempted in parallel
    expect(run.created.map((c) => c.build.pharmacyId)).toEqual(['pharmA'])
    expect(run.remaining.map((b) => b.pharmacyId)).toEqual(['pharmB', 'pharmC'])
    // Only remaining enqueued, with their ORIGINAL keys (replay-safe).
    expect(enqueue.mock.calls.map((c) => c[0].idempotencyKey)).toEqual(['kB', 'kC'])
    expect(run.enqueuedOffline).toBe(true)
  })
  it('non-network failure: nothing enqueued, remaining returned for retry', async () => {
    const post = vi.fn().mockRejectedValue(new Error('out of stock'))
    const enqueue = vi.fn()
    const run = await runCheckoutOrders(builds, {
      post,
      enqueue,
      shouldEnqueue: () => false,
    })
    expect(enqueue).not.toHaveBeenCalled()
    expect(run.created).toEqual([])
    expect(run.remaining).toHaveLength(3)
    expect(run.enqueuedOffline).toBe(false)
  })
  it('all succeed: no remaining, no error', async () => {
    const post = vi.fn().mockImplementation(async (b: any) => ({ order: { id: `o-${b.pharmacyId}` } }))
    const run = await runCheckoutOrders(builds, { post })
    expect(run.created).toHaveLength(3)
    expect(run.remaining).toEqual([])
    expect(run.error).toBeNull()
  })
})

describe('HIGH-20 wiring (source assertions)', () => {
  it('checkout: sequential run, coupon only to allocated pharmacy, pricePaise, no Promise.all', () => {
    const src = read('src/components/app/patient/checkout.tsx')
    expect(src).toContain('runCheckoutOrders')
    expect(src).toContain('g.pharmacyId === plan.couponPharmacyId')
    expect(src).toContain('pricePaise: paiseOf(it.price)')
    expect(src).toContain('idempotencyKey: orderPlan?.idempotencyKey')
    expect(src).not.toContain('Promise.all')
    expect(src).not.toContain('for (const b of builds) await enqueueOrderDraft(b)')
  })
  it('cart totals use the per-pharmacy plan', () => {
    const src = read('src/components/app/patient/cart.tsx')
    expect(src).toContain('buildCheckoutPlan')
    expect(src).not.toContain('groups[0]?.pharmacyId')
  })
  it('orders/create: pharmacy-bound replay + single coupon redemption', () => {
    const src = read('src/app/api/v1/orders/create/route.ts')
    expect(src).toContain('IDEMPOTENCY_KEY_REUSED')
    expect(src).toContain('COUPON_ALREADY_REDEEMED')
    expect(src).toContain('existing.pharmacyId !== pharmacyId')
  })
  it('outbox preserves caller idempotency key instead of minting a duplicate', () => {
    const src = read('src/lib/offline/outbox.ts')
    expect(src).toContain('suppliedKey')
  })
})
