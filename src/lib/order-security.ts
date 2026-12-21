// Pure security decisions for orders / delivery / payments (worker B,
// report §9 items 3-6). Routes own I/O; every fail-closed rule that can
// be decided from plain values lives here so it is unit-testable without
// a DB. Money is integer paise (BigInt).

export interface PaymentLike {
  method?: string | null
  status?: string | null
}

/** Transitions that dispense / dispatch / hand over medicine. */
export const PAID_GATED_TRANSITIONS = [
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const

/**
 * Non-COD orders must be Payment SUCCESS before CONFIRMED / dispatch /
 * DELIVERED. COD is the one true exception: cash is collected at
 * handover, so a PENDING COD payment may flow and is reconciled at
 * DELIVERED. A missing payment record fails closed. Client assertions
 * (markPaid) are never an input here.
 */
export function paymentGateBlock(
  payment: PaymentLike | null | undefined,
  nextStatus: string,
): string | null {
  if (!(PAID_GATED_TRANSITIONS as readonly string[]).includes(nextStatus)) return null
  if (!payment) return 'PAYMENT_REQUIRED'
  if (payment.method === 'COD') {
    // COD already settled (SUCCESS) or still collectable (PENDING) may
    // proceed; a refunded/failed COD payment may not be dispensed.
    return payment.status === 'PENDING' || payment.status === 'SUCCESS'
      ? null
      : 'PAYMENT_REQUIRED'
  }
  return payment.status === 'SUCCESS' ? null : 'PAYMENT_REQUIRED'
}

export type DeliveredActorDecision =
  | { ok: true; mode: 'PARTNER_OTP' | 'PICKUP_COUNTER' }
  | { ok: false; code: string }

/**
 * Who may mark an order DELIVERED via orders/[id]/status.
 * - DELIVERY fulfilment: ONLY the assigned delivery partner, and only
 *   with the patient's OTP (verified by the caller against the stored
 *   OTP). Pharmacy/admin can never mark a delivery delivered.
 * - PICKUP fulfilment: no delivery partner / OTP exists; the fulfilling
 *   pharmacy (or admin) records the counter handover from
 *   READY_FOR_PICKUP. This is the pre-existing pickup flow.
 */
export function deliveredActorDecision(input: {
  fulfilmentType?: string | null
  role: string
  isAssignedPartner: boolean
  isOwningPharmacy: boolean
  otpProvided: boolean
}): DeliveredActorDecision {
  if (input.fulfilmentType === 'PICKUP') {
    if (input.isOwningPharmacy || input.role === 'ADMIN' || input.role === 'SUPER_ADMIN') {
      return { ok: true, mode: 'PICKUP_COUNTER' }
    }
    return { ok: false, code: 'DELIVERED_FORBIDDEN' }
  }
  if (input.role !== 'DELIVERY_PARTNER' || !input.isAssignedPartner) {
    return { ok: false, code: 'DELIVERED_PARTNER_ONLY' }
  }
  if (!input.otpProvided) return { ok: false, code: 'OTP_REQUIRED' }
  return { ok: true, mode: 'PARTNER_OTP' }
}

export type WebhookCaptureDecision =
  | 'SUCCESS'
  | 'ALREADY_SUCCESS'
  | 'MISSING_AMOUNT'
  | 'AMOUNT_MISMATCH'
  | 'REFUNDED_NO_RESURRECT'

/**
 * payment.captured / order.paid decision. Missing amount FAILS (never
 * SUCCESS), a mismatch never succeeds, and a refunded / partially
 * refunded / refund-pending payment is never resurrected to SUCCESS by
 * a replayed capture.
 */
export function webhookCaptureDecision(input: {
  capturedAmountPaise: bigint | null
  expectedAmountPaise: bigint
  currentStatus: string
}): WebhookCaptureDecision {
  if (input.capturedAmountPaise == null) return 'MISSING_AMOUNT'
  if (input.capturedAmountPaise !== input.expectedAmountPaise) return 'AMOUNT_MISMATCH'
  if (['REFUNDED', 'PARTIAL_REFUND', 'REFUND_PENDING'].includes(input.currentStatus)) {
    return 'REFUNDED_NO_RESURRECT'
  }
  if (input.currentStatus === 'SUCCESS') return 'ALREADY_SUCCESS'
  return 'SUCCESS'
}

/**
 * payments/verify outcome for a signature-valid callback: only a
 * PENDING/FAILED payment may become SUCCESS; anything else reports its
 * real status (REFUNDED is never reported as SUCCESS).
 */
export function verifyPaymentDecision(currentStatus: string): {
  claimable: boolean
  reportStatus: string
} {
  if (currentStatus === 'PENDING' || currentStatus === 'FAILED') {
    return { claimable: true, reportStatus: 'SUCCESS' }
  }
  return { claimable: false, reportStatus: currentStatus }
}

/**
 * Client-sent price vs server catalogue/stock price. Returns true when
 * the client asserted a price that differs from the server price (the
 * route rejects; the server price is the only one ever charged).
 */
export function clientPriceMismatches(
  clientPricePaise: bigint | null,
  serverPricePaise: bigint,
): boolean {
  return clientPricePaise != null && clientPricePaise !== serverPricePaise
}

export type OrderItemPriceDecision =
  | { ok: true; pricePaise: bigint }
  | { ok: false; code: 'NON_CATALOGUE_ITEM' | 'PRICE_MISMATCH' }

/**
 * The ONLY price an order item may carry is a server price (the fulfilling
 * pharmacy's Inventory.sellingPrice). Audit item 10: a non-catalogue item
 * used to be priced from the client's pricePaise, with the pharmacist
 * schedule gate as the only backstop — but gate approval never re-prices,
 * so a client could name ₹1 for any unknown medicine and be charged ₹1.
 * Now: no server price = hard reject (NON_CATALOGUE_ITEM), whatever the
 * client sent. The pharmacist flow for unknown medicines is the
 * medicine-request quote / counter-bill path, where the pharmacy sets the
 * price server-side; once stocked in inventory the item orders normally.
 */
export function resolveOrderItemPrice(input: {
  serverPricePaise: bigint | null
  clientPricePaise: bigint | null
}): OrderItemPriceDecision {
  if (input.serverPricePaise == null) return { ok: false, code: 'NON_CATALOGUE_ITEM' }
  if (clientPriceMismatches(input.clientPricePaise, input.serverPricePaise)) {
    return { ok: false, code: 'PRICE_MISMATCH' }
  }
  return { ok: true, pricePaise: input.serverPricePaise }
}

/** One counter bill per prescription, enforced by Order.idempotencyKey @unique. */
export function counterBillIdempotencyKey(prescriptionId: string): string {
  return `counter-bill:${prescriptionId}`
}

/** Refund claim key, enforced by PaymentTransaction.idempotencyKey @unique. */
export function refundClaimKey(paymentId: string, idempotencyKey: string): string {
  return `refund:${paymentId}:${idempotencyKey}`
}
