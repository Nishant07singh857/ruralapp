// Checkout planning + orchestration (HIGH-20).
//
// One checkout = one order PER PHARMACY, each with its own delivery fee,
// platform fee and GST (server: src/app/api/v1/orders/create). The plan
// mirrors that exactly so the displayed total is the sum of the
// per-pharmacy order totals — never one fee/GST shown for N orders.
//
// Idempotency: every pharmacy order carries a stable key
// `${checkoutNonce}:${itemsHash}:${pharmacyId}` (pharmacyOrderKey).
// Retrying the same checkout (double tap,
// partial failure, offline outbox sync) replays server-side instead of
// creating duplicates. The checkoutKey must be stable for one cart
// signature and change when the cart contents change (see
// checkoutSignature + the checkout view's key cache).
//
// Coupon: redeemed ONCE, allocated to a single pharmacy order (the
// largest-subtotal group, which is also the group the coupon is validated
// against, so displayed discount == server discount). It is never sent
// to every pharmacy order.

import { percentOfPaise } from './money'

// Defaults mirror src/lib/checkout-fees (server config). The client
// should fetch GET /api/v1/checkout/fees and pass `fees` into
// buildCheckoutPlan so a config change cannot desync display vs server.
export const CHECKOUT_DELIVERY_FEE_PAISE = 3000
export const CHECKOUT_PLATFORM_FEE_PAISE = 1000
export const CHECKOUT_GST_PERCENT = 5

export interface CheckoutPlanFees {
  deliveryFeePaise: number
  platformFeePaise: number
  freeDeliveryThresholdPaise?: number
  gstBps?: number
}

export interface CheckoutGroupInput {
  pharmacyId: string
  pharmacyName?: string
  items: Array<{ medicineId?: string | null; medicineName: string; quantity: number; pricePaise: number }>
}

export interface CheckoutOrderPlan {
  pharmacyId: string
  pharmacyName?: string
  idempotencyKey: string
  medicineTotalPaise: number
  deliveryFeePaise: number
  platformFeePaise: number
  gstPaise: number
  discountPaise: number
  totalPaise: number
  couponApplied: boolean
}

export interface CheckoutPlan {
  orders: CheckoutOrderPlan[]
  medicineTotalPaise: number
  deliveryFeePaise: number
  platformFeePaise: number
  gstPaise: number
  discountPaise: number
  totalPaise: number
  /** Pharmacy the coupon is allocated to (largest subtotal), or null. */
  couponPharmacyId: string | null
  couponGroupSubtotalPaise: number
}

/** The single pharmacy a coupon belongs to: largest medicine subtotal
 * (ties: first group). Null when there are no groups. */
export function couponTargetGroup<T extends CheckoutGroupInput>(groups: T[]): T | null {
  let best: T | null = null
  let bestSubtotal = -1
  for (const g of groups) {
    const subtotal = g.items.reduce((s, it) => s + it.pricePaise * it.quantity, 0)
    if (subtotal > bestSubtotal) {
      best = g
      bestSubtotal = subtotal
    }
  }
  return best
}

/** FNV-1a hash, hex — stable across renders/sessions for same input. */
export function stableHash(input: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** Per-pharmacy idempotency key. The nonce scopes it to one checkout
 * session (a later identical cart is a new order); the items hash scopes
 * it to exactly these items (editing qty/price mints a new key instead of
 * replaying a stale order); other pharmacies succeeding/failing/removing
 * from the cart never changes this pharmacy's key, so a partial-failure
 * retry replays instead of duplicating. */
export function pharmacyOrderKey(
  checkoutNonce: string,
  group: CheckoutGroupInput,
  fulfilmentType: string,
  couponApplied: boolean,
): string {
  const items = group.items
    .map((it) => `${it.medicineId ?? it.medicineName}x${it.quantity}@${it.pricePaise}`)
    .sort()
    .join(',')
  return `${checkoutNonce}:${stableHash(`${fulfilmentType}|${couponApplied ? 'coupon' : 'plain'}|${items}`)}:${group.pharmacyId}`
}

export function buildCheckoutPlan(
  groups: CheckoutGroupInput[],
  opts: {
    fulfilmentType: 'DELIVERY' | 'PICKUP'
    checkoutKey: string
    /** Validated discount (paise) for the coupon-target group only. */
    couponDiscountPaise?: number
    /** Server-configured fees (GET /checkout/fees); defaults above. */
    fees?: CheckoutPlanFees
  },
): CheckoutPlan {
  const target = couponTargetGroup(groups)
  const orders: CheckoutOrderPlan[] = groups.map((g) => {
    const medicineTotalPaise = g.items.reduce((s, it) => s + it.pricePaise * it.quantity, 0)
    const fees = opts.fees
    const threshold = fees?.freeDeliveryThresholdPaise ?? 0
    const deliveryFeePaise =
      opts.fulfilmentType !== 'DELIVERY' ||
      (threshold > 0 && medicineTotalPaise >= threshold)
        ? 0
        : (fees?.deliveryFeePaise ?? CHECKOUT_DELIVERY_FEE_PAISE)
    const platformFeePaise = fees?.platformFeePaise ?? CHECKOUT_PLATFORM_FEE_PAISE
    const gstPaise = Number(
      percentOfPaise(BigInt(medicineTotalPaise), (fees?.gstBps ?? CHECKOUT_GST_PERCENT * 100) / 100),
    )
    const couponApplied = !!target && g.pharmacyId === target.pharmacyId && (opts.couponDiscountPaise ?? 0) > 0
    // Server caps discount at medicineTotal + deliveryFee; mirror it so
    // the displayed total can never go below the server total.
    const discountPaise = couponApplied
      ? Math.min(opts.couponDiscountPaise as number, medicineTotalPaise + deliveryFeePaise)
      : 0
    return {
      pharmacyId: g.pharmacyId,
      pharmacyName: g.pharmacyName,
      idempotencyKey: pharmacyOrderKey(opts.checkoutKey, g, opts.fulfilmentType, couponApplied),
      medicineTotalPaise,
      deliveryFeePaise,
      platformFeePaise,
      gstPaise,
      discountPaise,
      totalPaise: medicineTotalPaise + deliveryFeePaise + platformFeePaise + gstPaise - discountPaise,
      couponApplied,
    }
  })
  const sum = (f: (o: CheckoutOrderPlan) => number) => orders.reduce((s, o) => s + f(o), 0)
  return {
    orders,
    medicineTotalPaise: sum((o) => o.medicineTotalPaise),
    deliveryFeePaise: sum((o) => o.deliveryFeePaise),
    platformFeePaise: sum((o) => o.platformFeePaise),
    gstPaise: sum((o) => o.gstPaise),
    discountPaise: sum((o) => o.discountPaise),
    totalPaise: sum((o) => o.totalPaise),
    couponPharmacyId: target?.pharmacyId ?? null,
    couponGroupSubtotalPaise: target
      ? target.items.reduce((s, it) => s + it.pricePaise * it.quantity, 0)
      : 0,
  }
}

/** Stable signature of what would be ordered. Same signature => reuse the
 * same checkoutKey (retry-safe); any item/qty/price/fulfilment/coupon
 * change => new key, so a changed cart can never replay a stale order. */
export function checkoutSignature(
  groups: CheckoutGroupInput[],
  fulfilmentType: string,
  couponCode?: string | null,
): string {
  const parts = groups
    .map((g) =>
      `${g.pharmacyId}[${g.items
        .map((it) => `${it.medicineId ?? it.medicineName}x${it.quantity}@${it.pricePaise}`)
        .sort()
        .join(',')}]`,
    )
    .sort()
  return `${fulfilmentType}|${(couponCode || '').trim().toUpperCase()}|${parts.join('|')}`
}

export interface CheckoutBuild {
  pharmacyId: string
  idempotencyKey: string
  [key: string]: unknown
}

export interface CheckoutRunResult<B extends CheckoutBuild> {
  created: Array<{ build: B; orderId: string | null }>
  /** Builds not created (failed build + everything after it). */
  remaining: B[]
  error: unknown | null
  /** True when remaining builds were handed to the offline outbox. */
  enqueuedOffline: boolean
}

/** Create per-pharmacy orders SEQUENTIALLY (never parallel: a coupon can
 * only redeem once and a mid-flight failure must leave a known state).
 * On failure, already-created orders stay created; only the remaining
 * builds are returned for retry / offline enqueue — succeeded builds are
 * NEVER re-enqueued or re-posted with a new key, and every build keeps
 * its stable idempotencyKey so even an ambiguous retry replays. */
export async function runCheckoutOrders<B extends CheckoutBuild>(
  builds: B[],
  deps: {
    post: (build: B) => Promise<{ order?: { id?: string } | null }>
    /** Offline fallback (COD only, decided by caller via shouldEnqueue). */
    enqueue?: (build: B) => Promise<unknown>
    shouldEnqueue?: (error: unknown) => boolean
  },
): Promise<CheckoutRunResult<B>> {
  const created: CheckoutRunResult<B>['created'] = []
  for (let i = 0; i < builds.length; i++) {
    try {
      const res = await deps.post(builds[i])
      created.push({ build: builds[i], orderId: res?.order?.id ?? null })
    } catch (error) {
      const remaining = builds.slice(i)
      let enqueuedOffline = false
      if (deps.enqueue && deps.shouldEnqueue?.(error)) {
        for (const b of remaining) await deps.enqueue(b)
        enqueuedOffline = true
      }
      return { created, remaining, error, enqueuedOffline }
    }
  }
  return { created, remaining: [], error: null, enqueuedOffline: false }
}
