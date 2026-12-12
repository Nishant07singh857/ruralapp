// Razorpay gateway client — plain fetch, no SDK dependency.
//
// Env (names only; values come from the deployment secret store):
//   RAZORPAY_KEY_ID        public key id (also returned to the client)
//   RAZORPAY_KEY_SECRET    server secret — never sent to clients/logs
//   RAZORPAY_WEBHOOK_SECRET  webhook HMAC secret (used by the webhook route)
//
// Fail closed: with no keys configured, create/refund throw
// PaymentNotConfigured instead of faking success. All amounts are paise.

import { createHmac, timingSafeEqual } from 'crypto'

export class PaymentNotConfigured extends Error {
  readonly code = 'PAYMENT_NOT_CONFIGURED'
  constructor(message = 'Razorpay is not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET missing)') {
    super(message)
    this.name = 'PaymentNotConfigured'
  }
}

export class RazorpayError extends Error {
  readonly code = 'RAZORPAY_API_ERROR'
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'RazorpayError'
    this.status = status
  }
}

const API_BASE = 'https://api.razorpay.com/v1'

export function isRazorpayConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim())
}

function credentials(): { keyId: string; keySecret: string } {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim()
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim()
  if (!keyId || !keySecret) throw new PaymentNotConfigured()
  return { keyId, keySecret }
}

function toAmountPaise(value: bigint | number): number {
  const amount = typeof value === 'bigint' ? Number(value) : value
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new RangeError(`amountPaise must be a positive integer, got ${value}`)
  }
  return amount
}

async function razorpayFetch(path: string, body: Record<string, unknown>): Promise<any> {
  const { keyId, keySecret } = credentials()
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  const data: any = await res.json().catch(() => null)
  if (!res.ok) {
    const description = data?.error?.description || `Razorpay request failed (${res.status})`
    throw new RazorpayError(description, res.status)
  }
  return data
}

export async function createRazorpayOrder(input: {
  amountPaise: bigint | number
  receipt: string
  notes?: Record<string, string>
}): Promise<{ id: string; amountPaise: bigint; currency: string }> {
  const amount = toAmountPaise(input.amountPaise)
  const data = await razorpayFetch('/orders', {
    amount,
    currency: 'INR',
    receipt: input.receipt,
    ...(input.notes ? { notes: input.notes } : {}),
  })
  if (!data?.id) throw new RazorpayError('Razorpay order response missing id', 502)
  return {
    id: String(data.id),
    amountPaise: BigInt(data.amount ?? amount),
    currency: String(data.currency || 'INR'),
  }
}

export async function refundPayment(input: {
  paymentId: string
  amountPaise: bigint | number
}): Promise<{ id: string; amountPaise: bigint; status: string }> {
  const amount = toAmountPaise(input.amountPaise)
  if (!input.paymentId) throw new RangeError('paymentId is required')
  const data = await razorpayFetch(
    `/payments/${encodeURIComponent(input.paymentId)}/refund`,
    { amount },
  )
  if (!data?.id) throw new RazorpayError('Razorpay refund response missing id', 502)
  return {
    id: String(data.id),
    amountPaise: BigInt(data.amount ?? amount),
    status: String(data.status || 'pending'),
  }
}

function timingSafeHexEqual(expectedHex: string, provided: string): boolean {
  if (!provided || !/^[0-9a-fA-F]+$/.test(provided)) return false
  const expected = Buffer.from(expectedHex, 'hex')
  const actual = Buffer.from(provided, 'hex')
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}

/** Verify `x-razorpay-signature` for a webhook: HMAC-SHA256 hex of the raw body. */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string,
): boolean {
  if (!secret || !signature) return false
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex')
  return timingSafeHexEqual(expected, signature)
}

/** Verify checkout callback signature: HMAC-SHA256 hex of `orderId|paymentId`. */
export function verifyCheckoutSignature(input: {
  orderId: string
  paymentId: string
  signature: string
  secret: string
}): boolean {
  if (!input.secret || !input.signature || !input.orderId || !input.paymentId) return false
  const expected = createHmac('sha256', input.secret)
    .update(`${input.orderId}|${input.paymentId}`)
    .digest('hex')
  return timingSafeHexEqual(expected, input.signature)
}
