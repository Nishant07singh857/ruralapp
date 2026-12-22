'use client'

// Razorpay Checkout (UPI / Card / netbanking) — client side only.
// The server creates the Razorpay order (POST /payments/create-order) and the
// webhook is the ONLY thing that marks an order paid. This helper never marks
// anything paid locally; after the checkout handler fires we poll the order's
// payment status from our own API until the webhook lands (or we time out and
// tell the user honestly that verification is still pending).

import { api, paiseOf } from '@/lib/api-client'
import { friendlyError } from '@/lib/friendly-error'

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js'

let scriptPromise: Promise<boolean> | null = null

export function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)
  if ((window as any).Razorpay) return Promise.resolve(true)
  if (!scriptPromise) {
    scriptPromise = new Promise<boolean>((resolve) => {
      const script = document.createElement('script')
      script.src = CHECKOUT_SRC
      script.async = true
      script.onload = () => resolve(!!(window as any).Razorpay)
      script.onerror = () => {
        scriptPromise = null
        resolve(false)
      }
      document.body.appendChild(script)
    })
  }
  return scriptPromise
}

export interface CreateOrderResult {
  razorpayOrderId: string
  amountPaise: number
  currency: string
  keyId: string
}

export type PayOutcome =
  | { kind: 'paid' }
  | { kind: 'pending-verify' }
  | { kind: 'dismissed' }
  | { kind: 'failed'; message: string }
  | { kind: 'not-configured' }

function isNotConfigured(e: any): boolean {
  return e?.status === 503 || e?.code === 'PAYMENTS_NOT_CONFIGURED' || e?.code === 'RAZORPAY_NOT_CONFIGURED'
}

async function pollPaymentStatus(orderId: string, attempts = 10, delayMs = 2000): Promise<'paid' | 'failed' | 'pending'> {
  for (let i = 0; i < attempts; i++) {
    try {
      const data = await api.get<{ order: { payment: { status: string } | null } }>(`/orders/${orderId}`)
      const status = data.order?.payment?.status
      if (status === 'SUCCESS' || status === 'PAID') return 'paid'
      if (status === 'FAILED') return 'failed'
    } catch {
      // transient — keep polling
    }
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, delayMs))
  }
  return 'pending'
}

/**
 * Pay for one already-created order via Razorpay.
 * onVerifying fires when checkout succeeded and we start polling the server.
 */
export async function payOrderWithRazorpay(
  orderId: string,
  opts: { name?: string; description?: string; onVerifying?: () => void } = {},
): Promise<PayOutcome> {
  let created: CreateOrderResult
  try {
    const res = await api.post<any>('/payments/create-order', { orderId })
    created = {
      razorpayOrderId: res.razorpayOrderId ?? res.orderId ?? res.id,
      amountPaise: paiseOf(res.amountPaise ?? res.amount),
      currency: res.currency ?? 'INR',
      keyId: res.keyId ?? res.key,
    }
    if (!created.razorpayOrderId || !created.keyId) {
      return { kind: 'failed', message: 'Payment could not be started. Please try again or choose Cash on Delivery.' }
    }
  } catch (e: any) {
    if (isNotConfigured(e)) return { kind: 'not-configured' }
    return { kind: 'failed', message: friendlyError(e, 'Payment could not be started.') }
  }

  const loaded = await loadRazorpayScript()
  if (!loaded) {
    return { kind: 'failed', message: 'Payment page could not load. Check your connection and try again, or choose Cash on Delivery.' }
  }

  const checkoutResult = await new Promise<'success' | 'dismissed' | 'failed'>((resolve) => {
    let settled = false
    const settle = (v: 'success' | 'dismissed' | 'failed') => {
      if (!settled) {
        settled = true
        resolve(v)
      }
    }
    const rzp = new (window as any).Razorpay({
      key: created.keyId,
      amount: created.amountPaise, // paise — Razorpay's unit
      currency: created.currency,
      order_id: created.razorpayOrderId,
      name: opts.name ?? 'Swasth',
      description: opts.description ?? 'Medicine order',
      handler: () => settle('success'),
      modal: { ondismiss: () => settle('dismissed') },
    })
    rzp.on('payment.failed', () => settle('failed'))
    rzp.open()
  })

  if (checkoutResult === 'dismissed') return { kind: 'dismissed' }
  if (checkoutResult === 'failed') {
    return { kind: 'failed', message: 'The payment was declined or failed at the bank.' }
  }

  // Checkout handler fired — money may have moved, but ONLY the server
  // webhook confirms it. Poll our API; never mark paid client-side.
  opts.onVerifying?.()
  const status = await pollPaymentStatus(orderId)
  if (status === 'paid') return { kind: 'paid' }
  if (status === 'failed') return { kind: 'failed', message: 'The bank reported this payment as failed.' }
  return { kind: 'pending-verify' }
}

/**
 * Pay for a PAST_DUE subscription via Razorpay Checkout.
 * Server creates the order (POST /subscriptions/checkout) and verifies
 * signature + amount (PUT /subscriptions/checkout) before activating —
 * the client never marks anything paid by itself.
 */
export async function paySubscriptionWithRazorpay(
  subscriptionId: string,
  opts: { name?: string; description?: string } = {},
): Promise<PayOutcome> {
  let created: CreateOrderResult
  try {
    const res = await api.post<any>('/subscriptions/checkout', { subscriptionId })
    created = {
      razorpayOrderId: res.razorpayOrderId,
      amountPaise: paiseOf(res.amountPaise),
      currency: res.currency ?? 'INR',
      keyId: res.keyId,
    }
    if (!created.razorpayOrderId || !created.keyId) return { kind: 'failed', message: 'Payment could not be started.' }
  } catch (e: any) {
    if (e?.status === 503 || e?.code === 'PAYMENT_NOT_CONFIGURED') return { kind: 'not-configured' }
    return { kind: 'failed', message: friendlyError(e, 'Payment could not be started.') }
  }
  const loaded = await loadRazorpayScript()
  if (!loaded) return { kind: 'failed', message: 'Payment page could not load. Check your connection and try again.' }

  const result = await new Promise<
    | { kind: 'success'; paymentId: string; signature: string }
    | { kind: 'dismissed' }
    | { kind: 'failed' }
  >((resolve) => {
    let settled = false
    const settle = (v: any) => { if (!settled) { settled = true; resolve(v) } }
    const rzp = new (window as any).Razorpay({
      key: created.keyId,
      amount: created.amountPaise,
      currency: created.currency,
      order_id: created.razorpayOrderId,
      name: opts.name ?? 'Swasth',
      description: opts.description ?? 'Pro subscription',
      handler: (resp: any) => settle({
        kind: 'success',
        paymentId: resp.razorpay_payment_id,
        signature: resp.razorpay_signature,
      }),
      modal: { ondismiss: () => settle({ kind: 'dismissed' }) },
    })
    rzp.on('payment.failed', () => settle({ kind: 'failed' }))
    rzp.open()
  })
  if (result.kind === 'dismissed') return { kind: 'dismissed' }
  if (result.kind === 'failed') return { kind: 'failed', message: 'The payment was declined or failed at the bank.' }

  try {
    await api.put('/subscriptions/checkout', {
      subscriptionId,
      razorpayOrderId: created.razorpayOrderId,
      razorpayPaymentId: result.paymentId,
      razorpaySignature: result.signature,
    })
    return { kind: 'paid' }
  } catch (e: any) {
    // Money may have moved; server verification is pending/failed.
    return { kind: 'pending-verify' }
  }
}
