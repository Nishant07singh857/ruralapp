// Razorpay Subscriptions (recurring mandates) abstraction — plain fetch,
// same fail-closed contract as razorpay.ts. No SDK dependency.
//
// Env (names only; values from the deployment secret store):
//   RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET   API auth (shared with orders)
//   RAZORPAY_WEBHOOK_SECRET                 webhook HMAC (webhook route)
//   RAZORPAY_PLAN_<PLAN>_<CYCLE>            Razorpay plan id per plan/cycle,
//     e.g. RAZORPAY_PLAN_PATIENT_CARE_MONTHLY, RAZORPAY_PLAN_PHARMACY_PRO_YEARLY
//     (plans are created once in the Razorpay dashboard/API by ops; the
//     amount on the Razorpay plan MUST equal plans.ts price for that
//     plan/cycle — the webhook re-checks charged amount vs DB row.)
//
// Fail closed: missing keys or missing plan id throw PaymentNotConfigured
// (503 at the route) instead of faking a subscription. Amounts never come
// from the client; they live on the Razorpay plan + local Subscription row.

import { PaymentNotConfigured, RazorpayError, isRazorpayConfigured } from './razorpay'
import type { PaymentCycle, PlanId } from '@/lib/plans'

const API_BASE = 'https://api.razorpay.com/v1'

export function razorpayPlanEnvKey(plan: PlanId, cycle: PaymentCycle): string {
  return `RAZORPAY_PLAN_${plan}_${cycle}`
}

export function razorpayPlanId(plan: PlanId, cycle: PaymentCycle): string | null {
  return process.env[razorpayPlanEnvKey(plan, cycle)]?.trim() || null
}

/** True only when keys AND the plan id for this plan/cycle are configured. */
export function isSubscriptionBillingConfigured(plan: PlanId, cycle: PaymentCycle): boolean {
  return isRazorpayConfigured() && Boolean(razorpayPlanId(plan, cycle))
}

async function razorpayFetch(path: string, body: Record<string, unknown>): Promise<any> {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim()
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim()
  if (!keyId || !keySecret) throw new PaymentNotConfigured()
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

export interface CreatedRazorpaySubscription {
  id: string
  status: string
  /** Hosted mandate-authorisation link for the customer (may be null). */
  shortUrl: string | null
  providerPlanId: string
}

/**
 * Create a recurring subscription. totalCount bounds the mandate:
 * MONTHLY -> 12 charges, YEARLY -> 5 charges (re-subscribe after that;
 * Razorpay requires a finite count). notes bind the provider subscription
 * to the local row for webhook reconciliation.
 */
export async function createRazorpaySubscription(input: {
  plan: PlanId
  cycle: PaymentCycle
  localSubscriptionId: string
  customerNotify?: boolean
}): Promise<CreatedRazorpaySubscription> {
  const providerPlanId = razorpayPlanId(input.plan, input.cycle)
  if (!providerPlanId) {
    throw new PaymentNotConfigured(
      `Razorpay plan not configured (${razorpayPlanEnvKey(input.plan, input.cycle)} missing)`,
    )
  }
  const data = await razorpayFetch('/subscriptions', {
    plan_id: providerPlanId,
    total_count: input.cycle === 'YEARLY' ? 5 : 12,
    customer_notify: input.customerNotify === false ? 0 : 1,
    notes: {
      subscriptionId: input.localSubscriptionId,
      plan: input.plan,
      paymentCycle: input.cycle,
      kind: 'subscription',
    },
  })
  if (!data?.id) throw new RazorpayError('Razorpay subscription response missing id', 502)
  return {
    id: String(data.id),
    status: String(data.status || 'created'),
    shortUrl: typeof data.short_url === 'string' ? data.short_url : null,
    providerPlanId,
  }
}

/**
 * Cancel at the provider. cancelAtCycleEnd=true keeps the paid period
 * running (our default); false cancels immediately (admin/refund flows).
 */
export async function cancelRazorpaySubscription(
  providerSubscriptionId: string,
  opts: { cancelAtCycleEnd?: boolean } = {},
): Promise<{ id: string; status: string }> {
  if (!providerSubscriptionId) throw new RangeError('providerSubscriptionId is required')
  const data = await razorpayFetch(
    `/subscriptions/${encodeURIComponent(providerSubscriptionId)}/cancel`,
    { cancel_at_cycle_end: opts.cancelAtCycleEnd === false ? 0 : 1 },
  )
  return { id: String(data?.id || providerSubscriptionId), status: String(data?.status || 'cancelled') }
}
