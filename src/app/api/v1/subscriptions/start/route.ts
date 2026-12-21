import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { PLANS, isPlanId, planPricePaise, type PaymentCycle } from '@/lib/plans'
import {
  createRazorpaySubscription,
  isSubscriptionBillingConfigured,
} from '@/lib/payments/razorpay-subscriptions'
import { PaymentNotConfigured, RazorpayError } from '@/lib/payments/razorpay'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'

const postBodySchema = z.object({
  plan: z.string().max(40),
  paymentCycle: z.string().max(20).nullable().optional(),
})

export const runtime = 'nodejs'

// POST /api/v1/subscriptions/start { plan, paymentCycle }
// Starts a Razorpay recurring subscription (mandate): creates the local
// PAST_DUE row (no entitlement until a verified subscription.charged
// webhook; authenticated/activated alone never activates), creates the provider subscription bound via notes, returns
// the hosted shortUrl for mandate authorisation. Fail closed 503 when
// keys or the RAZORPAY_PLAN_<PLAN>_<CYCLE> plan id are not configured —
// the one-time checkout path (/subscriptions + /subscriptions/checkout)
// remains available in that case. Provider columns land with the 90-day
// schema migration (B-care.md); writes use `as any` until then.
async function postHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const planRaw = parsedBody.data.plan.toUpperCase()
  if (!isPlanId(planRaw) || planRaw === 'FREE') return badRequest('Invalid plan')
  const plan = planRaw
  const cycle: PaymentCycle =
    (parsedBody.data.paymentCycle || 'MONTHLY').toUpperCase() === 'YEARLY' ? 'YEARLY' : 'MONTHLY'

  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  if (!isAdmin && !PLANS[plan].roles.includes(session.role)) {
    return badRequest(`${plan} is not available for ${session.role} accounts`)
  }
  if (!isSubscriptionBillingConfigured(plan, cycle)) {
    return fail(
      { code: 'PAYMENT_NOT_CONFIGURED', message: 'Recurring billing is not configured for this plan' },
      503,
    )
  }

  const existing = await db.subscription.findFirst({
    where: { userId: session.userId, plan, status: { in: ['ACTIVE', 'PAST_DUE'] } },
  })
  if (existing) {
    return badRequest(
      existing.status === 'ACTIVE'
        ? 'You already have an active subscription to this plan'
        : 'A subscription to this plan is already awaiting payment',
    )
  }

  const amountPaise = planPricePaise(plan, cycle)
  const subDb = db.subscription as any
  const subscription = await subDb.create({
    data: {
      userId: session.userId,
      plan,
      status: 'PAST_DUE', // activates only via verified webhook charge
      startedAt: new Date(),
      expiresAt: null,
      amount: amountPaise,
      paymentCycle: cycle,
      autoRenew: true,
      provider: 'razorpay',
    },
  })

  try {
    const provider = await createRazorpaySubscription({
      plan,
      cycle,
      localSubscriptionId: subscription.id,
    })
    const updated = await subDb.update({
      where: { id: subscription.id },
      data: { providerSubscriptionId: provider.id, providerPlanId: provider.providerPlanId },
    })
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'SUBSCRIPTION_STARTED',
        resourceType: 'Subscription',
        resourceId: subscription.id,
        metadata: JSON.stringify({ plan, paymentCycle: cycle, amountPaise: Number(amountPaise), providerSubscriptionId: provider.id }),
      },
    }).catch(() => {})
    return ok({
      subscription: updated,
      providerSubscriptionId: provider.id,
      shortUrl: provider.shortUrl,
      status: provider.status,
      amountPaise: Number(amountPaise),
      paymentRequired: true,
    })
  } catch (err) {
    // Provider creation failed: expire the local row so the user can retry
    // instead of being blocked by a dangling PAST_DUE.
    await subDb.update({ where: { id: subscription.id }, data: { status: 'EXPIRED', autoRenew: false } }).catch(() => {})
    if (err instanceof PaymentNotConfigured) {
      return fail({ code: err.code, message: 'Recurring billing is not configured' }, 503)
    }
    if (err instanceof RazorpayError) {
      return fail({ code: err.code, message: 'Payment gateway error, please retry' }, 502)
    }
    throw err
  }
}

export const POST = withObservability({ name: 'subscriptions.start' }, postHandler)
