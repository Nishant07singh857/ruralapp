import { emitEvent } from '@/lib/analytics'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { formatINR } from '@/lib/money'
import { z } from 'zod'
import { parseBody, scalarSchema } from '@/lib/validation'
import { PLANS, isPlanId, planCatalogue, planPricePaise, type PaymentCycle } from '@/lib/plans'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postHandlerBodySchema = z.object({
  plan: scalarSchema.nullable().optional(),
  paymentCycle: scalarSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// Plan catalogue lives in @/lib/plans (FREE/PATIENT_CARE/PHARMACY_PRO/
// DOCTOR_PRO, paise prices + feature matrix + gating).

// GET /api/v1/subscriptions — current user's subscriptions + plan catalogue
async function getHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const subscriptions = await db.subscription.findMany({
    where: { userId: session.userId },
    orderBy: { createdAt: 'desc' },
  })
  const now = new Date()
  const activeOrCancelled = subscriptions.find(
    (s: any) => (s.status === 'ACTIVE' || s.status === 'CANCELLED') && s.expiresAt != null && s.expiresAt > now,
  )
  return ok({
    current: activeOrCancelled || null,
    history: subscriptions,
    plans: planCatalogue(),
  })
}

// POST /api/v1/subscriptions — Body: { plan, paymentCycle }
// No mock payment: the Payment model is order-scoped, so subscription
// billing has no gateway path yet. The subscription is created PAST_DUE
// (not ACTIVE) with the paise amount recorded; activation requires a real
// captured payment, which is future billing scope. Never fake success.
async function postHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, postHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const plan = (body.plan || '').toString().toUpperCase()
  const paymentCycle: PaymentCycle = (body.paymentCycle || 'MONTHLY').toString().toUpperCase() === 'YEARLY' ? 'YEARLY' : 'MONTHLY'

  if (!isPlanId(plan) || plan === 'FREE') return badRequest('Invalid plan')
  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  if (!isAdmin && !PLANS[plan].roles.includes(session.role)) {
    return badRequest(`${plan} is not available for ${session.role} accounts`)
  }

  // A plan whose expiresAt has passed is expired even if the dunning
  // job has not flipped it yet — otherwise renew was blocked forever
  // with "already active" while GET already reported no current plan.
  await db.subscription.updateMany({
    where: {
      userId: session.userId, plan,
      status: { in: ['ACTIVE', 'CANCELLED'] },
      expiresAt: { lte: new Date() },
    },
    data: { status: 'EXPIRED', autoRenew: false },
  }).catch(() => {})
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

  const amountPaise = planPricePaise(plan, paymentCycle)
  const subscription = await db.subscription.create({
    data: {
      userId: session.userId,
      plan,
      status: 'PAST_DUE', // activates only after a real captured payment
      startedAt: new Date(),
      expiresAt: null,
      amount: amountPaise,
      paymentCycle,
      autoRenew: false,
    },
  })

  await db.notification.create({
    data: {
      userId: session.userId,
      type: 'SUBSCRIPTION_PAYMENT_REQUIRED',
      title: 'Subscription Payment Required',
      message: `Your ${plan} ${paymentCycle.toLowerCase()} subscription (${formatINR(amountPaise)}) is awaiting payment and is not active yet.`,
      data: JSON.stringify({ subscriptionId: subscription.id, plan, paymentCycle, amountPaise: Number(amountPaise) }),
    },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'SUBSCRIPTION_CREATED',
      resourceType: 'Subscription',
      resourceId: subscription.id,
      metadata: JSON.stringify({ plan, paymentCycle, amountPaise: Number(amountPaise), status: 'PAST_DUE' }),
    },
  })

  void emitEvent({ event: 'subscription_created', aggregateType: 'subscription', aggregateId: subscription.id, actorId: session.userId, metadata: { plan, paymentCycle } })
  return ok({ subscription, paymentRequired: true, amountPaise: Number(amountPaise) })
}

export const GET = withObservability({ name: 'subscriptions.list' }, getHandler)
export const POST = withObservability({ name: 'subscriptions.create' }, postHandler)
