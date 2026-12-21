import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  paymentGateBlock,
  deliveredActorDecision,
  webhookCaptureDecision,
  verifyPaymentDecision,
  clientPriceMismatches,
  counterBillIdempotencyKey,
  refundClaimKey,
} from '@/lib/order-security'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('§9.3 delivery OTP — who may mark DELIVERED', () => {
  it('pharmacy cannot mark a delivery delivered, even with an OTP', () => {
    expect(
      deliveredActorDecision({
        fulfilmentType: 'DELIVERY', role: 'PHARMACY_ADMIN',
        isAssignedPartner: false, isOwningPharmacy: true, otpProvided: true,
      }).ok,
    ).toBe(false)
  })
  it('admin cannot mark a delivery delivered', () => {
    expect(
      deliveredActorDecision({
        fulfilmentType: 'DELIVERY', role: 'ADMIN',
        isAssignedPartner: false, isOwningPharmacy: false, otpProvided: true,
      }),
    ).toEqual({ ok: false, code: 'DELIVERED_PARTNER_ONLY' })
  })
  it('unassigned partner cannot mark delivered', () => {
    expect(
      deliveredActorDecision({
        fulfilmentType: 'DELIVERY', role: 'DELIVERY_PARTNER',
        isAssignedPartner: false, isOwningPharmacy: false, otpProvided: true,
      }).ok,
    ).toBe(false)
  })
  it('assigned partner without OTP is blocked', () => {
    expect(
      deliveredActorDecision({
        fulfilmentType: 'DELIVERY', role: 'DELIVERY_PARTNER',
        isAssignedPartner: true, isOwningPharmacy: false, otpProvided: false,
      }),
    ).toEqual({ ok: false, code: 'OTP_REQUIRED' })
  })
  it('assigned partner with OTP may deliver; pickup counter handover stays pharmacy', () => {
    expect(
      deliveredActorDecision({
        fulfilmentType: 'DELIVERY', role: 'DELIVERY_PARTNER',
        isAssignedPartner: true, isOwningPharmacy: false, otpProvided: true,
      }),
    ).toEqual({ ok: true, mode: 'PARTNER_OTP' })
    expect(
      deliveredActorDecision({
        fulfilmentType: 'PICKUP', role: 'PHARMACIST',
        isAssignedPartner: false, isOwningPharmacy: true, otpProvided: false,
      }),
    ).toEqual({ ok: true, mode: 'PICKUP_COUNTER' })
  })
  it('orders/status verifies OTP and restricts partner to DELIVERED', () => {
    const src = read('src/app/api/v1/orders/[id]/status/route.ts')
    expect(src).toContain('deliveredActorDecision')
    expect(src).toContain('INVALID_OTP')
    expect(src).toContain("nextStatus !== 'DELIVERED'")
  })
  it('pharmacy/admin UI never renders the OTP and pharmacy has no delivered button for delivery', () => {
    const pharm = read('src/components/app/pharmacy/order-detail.tsx')
    expect(pharm).not.toContain('order.delivery.otp')
    expect(pharm).not.toContain('markPaid')
    const admin = read('src/components/app/admin/orders.tsx')
    expect(admin).not.toContain('selected.delivery.otp')
    const list = read('src/components/app/pharmacy/orders.tsx')
    expect(list).not.toContain('markPaid')
  })
  it('OTP is revealed only to the owning patient on a live order', () => {
    const src = read('src/app/api/v1/orders/[id]/route.ts')
    expect(src).toContain("session.role === 'PATIENT'")
    expect(src).toContain("'CANCELLED', 'REJECTED', 'FAILED', 'REFUNDED', 'EXPIRED'")
  })
})

describe('§9.4 unpaid delivered + price trust', () => {
  it('non-COD PENDING blocks CONFIRMED/dispatch/DELIVERED', () => {
    for (const s of ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
      expect(paymentGateBlock({ method: 'UPI', status: 'PENDING' }, s)).toBe('PAYMENT_REQUIRED')
      expect(paymentGateBlock({ method: 'CARD', status: 'FAILED' }, s)).toBe('PAYMENT_REQUIRED')
      expect(paymentGateBlock(null, s)).toBe('PAYMENT_REQUIRED')
    }
  })
  it('non-COD SUCCESS flows; cancel/reject are not payment-gated', () => {
    expect(paymentGateBlock({ method: 'UPI', status: 'SUCCESS' }, 'DELIVERED')).toBeNull()
    expect(paymentGateBlock({ method: 'UPI', status: 'PENDING' }, 'CANCELLED')).toBeNull()
  })
  it('true COD flows pending and is collected at delivery; refunded COD blocked', () => {
    expect(paymentGateBlock({ method: 'COD', status: 'PENDING' }, 'CONFIRMED')).toBeNull()
    expect(paymentGateBlock({ method: 'COD', status: 'PENDING' }, 'DELIVERED')).toBeNull()
    expect(paymentGateBlock({ method: 'COD', status: 'REFUNDED' }, 'DELIVERED')).toBe('PAYMENT_REQUIRED')
  })
  it('client price differing from catalogue price is a mismatch', () => {
    expect(clientPriceMismatches(1n, 5000n)).toBe(true)
    expect(clientPriceMismatches(5000n, 5000n)).toBe(false)
    expect(clientPriceMismatches(null, 5000n)).toBe(false)
  })
  it('orders/create rejects out-of-stock catalogue item at client price', () => {
    const src = read('src/app/api/v1/orders/create/route.ts')
    expect(src).toContain('catalogueMed && !invRow')
    expect(src).toContain("'OUT_OF_STOCK'")
    // Price decision (PRICE_MISMATCH / NON_CATALOGUE_ITEM) lives in
    // resolveOrderItemPrice (src/lib/order-security.ts, unit-tested in
    // round1-security-ci.test.ts); the route must route every item via it.
    expect(src).toContain('resolveOrderItemPrice')
    // name-matched stocked items reserve stock under the catalogue id
    expect(src).toContain('resolvedMedicineId = catalogueMed.id')
  })
  it('payment gate is wired into both status routes; markPaid never read as proof', () => {
    expect(read('src/app/api/v1/orders/[id]/status/route.ts')).toContain('paymentGateBlock(order.payment, nextStatus)')
    expect(read('src/app/api/v1/delivery/orders/[id]/status/route.ts')).toContain('paymentGateBlock(order.payment, orderStatusForGate)')
  })
})

describe('§9.5 payments integrity', () => {
  it('webhook missing amount fails, never SUCCESS', () => {
    expect(webhookCaptureDecision({ capturedAmountPaise: null, expectedAmountPaise: 1000n, currentStatus: 'PENDING' }))
      .toBe('MISSING_AMOUNT')
  })
  it('webhook amount mismatch never succeeds', () => {
    expect(webhookCaptureDecision({ capturedAmountPaise: 1n, expectedAmountPaise: 1000n, currentStatus: 'PENDING' }))
      .toBe('AMOUNT_MISMATCH')
  })
  it('capture never resurrects a refunded payment', () => {
    for (const st of ['REFUNDED', 'PARTIAL_REFUND', 'REFUND_PENDING']) {
      expect(webhookCaptureDecision({ capturedAmountPaise: 1000n, expectedAmountPaise: 1000n, currentStatus: st }))
        .toBe('REFUNDED_NO_RESURRECT')
    }
    expect(webhookCaptureDecision({ capturedAmountPaise: 1000n, expectedAmountPaise: 1000n, currentStatus: 'PENDING' }))
      .toBe('SUCCESS')
  })
  it('verify reports REFUNDED as REFUNDED, not SUCCESS', () => {
    expect(verifyPaymentDecision('REFUNDED')).toEqual({ claimable: false, reportStatus: 'REFUNDED' })
    expect(verifyPaymentDecision('PARTIAL_REFUND').claimable).toBe(false)
    expect(verifyPaymentDecision('PENDING')).toEqual({ claimable: true, reportStatus: 'SUCCESS' })
  })
  it('webhook: no success notification on mismatch/missing; unknown payment persisted + retry', () => {
    const src = read('src/app/api/v1/payments/webhook/route.ts')
    expect(src).toContain("captureOutcome === 'SUCCESS'")
    expect(src).toContain('PAYMENT_AMOUNT_MISSING')
    expect(src).toContain('reconciliation')
    expect(src).toContain('UNKNOWN_PAYMENT')
    expect(src).not.toContain('unknownPayment: true })\n  }')
  })
  it('refund claim is atomic: unique key, row lock, audit before money', () => {
    const src = read('src/app/api/v1/payments/refund/route.ts')
    expect(src).toContain('FOR UPDATE')
    expect(src).toContain('PAYMENT_REFUND_CLAIMED')
    expect(src).toContain('idempotencyKey: claimKey')
    expect(src).not.toContain('take: 20')
    expect(refundClaimKey('pay1', 'k1')).toBe('refund:pay1:k1')
    const schema = read('prisma/schema.prisma')
    expect(schema).toContain('idempotencyKey String? @unique')
    const migration = read('prisma/migrations/20261216121000_security_payments/migration.sql')
    expect(migration).toContain('CREATE UNIQUE INDEX')
  })
})

describe('§9.6 create-bill', () => {
  it('one deterministic bill key per prescription', () => {
    expect(counterBillIdempotencyKey('rx1')).toBe('counter-bill:rx1')
  })
  it('only routed Rx, consumed check, stock decrement, server price', () => {
    const src = read('src/app/api/v1/pharmacy/create-bill/route.ts')
    expect(src).toContain('prescription.pharmacyId !== pharmacyId')
    expect(src).toContain('RX_ALREADY_BILLED')
    expect(src).toContain('counterBillIdempotencyKey(body.prescriptionId)')
    expect(src).toContain('reserveStock(tx')
    expect(src).toContain('consumeStock(tx')
    expect(src).toContain('inv.sellingPrice')
    expect(src).toContain('PRICE_MISMATCH')
    expect(src).toContain('QTY_EXCEEDS_PRESCRIPTION')
  })
})
