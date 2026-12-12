import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, fail, requireRole } from '@/lib/api'
import { cancelRazorpaySubscription } from '@/lib/payments/razorpay-subscriptions'
import { isRazorpayConfigured, PaymentNotConfigured, RazorpayError } from '@/lib/payments/razorpay'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, scalarSchema } from '@/lib/validation'

const patchHandlerBodySchema = z.object({
  action: scalarSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getHandlerParamsSchema = z.object({
  id: idSchema,
})

const patchHandlerParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/subscriptions/[id] — fetch a single subscription (owner only)
async function getHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getHandlerParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const sub = await db.subscription.findUnique({ where: { id } })
  if (!sub) return notFound('Subscription not found')
  // RBAC: only the owner or an admin can see a subscription
  if (sub.userId !== session.userId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    return badRequest('Access denied')
  }
  return ok({ subscription: sub })
}

// PATCH /api/v1/subscriptions/[id] — cancel-at-period-end: status stays
// ACTIVE with autoRenew=false + cancelAtPeriodEnd=true; access runs to
// expiresAt, then the dunning cron flips it to CANCELLED. Provider
// (Razorpay) subscriptions are cancelled at cycle end first — if the
// provider call fails, nothing is changed locally (no fake cancel).
// Reactivate clears the flag, except after a provider cancel (Razorpay
// cannot un-cancel; user must start a new subscription).
async function patchHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, patchHandlerParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Authentication required')

  const parsedBody = await parseBody(req, patchHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const action = body.action || 'cancel'

  const sub = await db.subscription.findUnique({ where: { id } })
  if (!sub) return notFound('Subscription not found')
  if (sub.userId !== session.userId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    return badRequest('Access denied')
  }
  if (action === 'cancel' && sub.status !== 'ACTIVE' && sub.status !== 'PAST_DUE') {
    return badRequest('Only active or past-due subscriptions can be cancelled')
  }
  if (action === 'cancel' && (sub as any).cancelAtPeriodEnd) {
    return badRequest('Subscription is already set to cancel at period end')
  }
  if (action === 'reactivate') {
    if (sub.status === 'PAST_DUE') {
      return badRequest('Subscription is awaiting payment and cannot be reactivated without payment')
    }
    if (sub.status === 'ACTIVE' && (sub as any).cancelAtPeriodEnd) {
      if ((sub as any).providerSubscriptionId) {
        return badRequest('Provider subscription already cancelled at cycle end; please start a new subscription')
      }
      // local-only cancel-at-period-end: fall through to clear the flag
    } else if (sub.status !== 'CANCELLED') {
      return badRequest('Only cancelled subscriptions can be reactivated')
    }
    if (sub.expiresAt && sub.expiresAt <= new Date()) {
      return badRequest('Subscription cycle has ended; please subscribe again')
    }
  }

  let updated: any
  if (action === 'cancel') {
    const providerSubscriptionId = (sub as any).providerSubscriptionId as string | null
    if (providerSubscriptionId) {
      if (!isRazorpayConfigured()) {
        return fail({ code: 'PAYMENT_NOT_CONFIGURED', message: 'Billing provider is not configured; cannot cancel provider subscription' }, 503)
      }
      try {
        await cancelRazorpaySubscription(providerSubscriptionId, { cancelAtCycleEnd: true })
      } catch (err) {
        if (err instanceof PaymentNotConfigured) {
          return fail({ code: err.code, message: 'Billing provider is not configured' }, 503)
        }
        if (err instanceof RazorpayError) {
          return fail({ code: err.code, message: 'Payment gateway error, please retry' }, 502)
        }
        throw err
      }
    }
    try {
      updated = await (db.subscription as any).update({
        where: { id },
        data: { autoRenew: false, cancelAtPeriodEnd: true, cancelledAt: new Date() },
      })
    } catch {
      // Pre-migration fallback (no cancelAtPeriodEnd column yet): legacy
      // CANCELLED status still entitles until expiresAt via plans.ts.
      updated = await db.subscription.update({
        where: { id },
        data: { status: 'CANCELLED', autoRenew: false },
      })
    }
    await db.notification.create({
      data: {
        userId: sub.userId,
        type: 'SUBSCRIPTION_CANCELLED',
        title: 'Subscription Cancelled',
        message: `Your ${sub.plan} subscription will not renew. Access continues until ${sub.expiresAt ? new Date(sub.expiresAt).toLocaleDateString() : 'end of cycle'}.`,
        data: JSON.stringify({ subscriptionId: id }),
      },
    })
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'SUBSCRIPTION_CANCELLED',
        resourceType: 'Subscription',
        resourceId: id,
        metadata: JSON.stringify({ plan: sub.plan }),
      },
    })
  } else if (action === 'reactivate') {
    try {
      updated = await (db.subscription as any).update({
        where: { id },
        data: { status: 'ACTIVE', autoRenew: true, cancelAtPeriodEnd: false, cancelledAt: null },
      })
    } catch {
      updated = await db.subscription.update({
        where: { id },
        data: { status: 'ACTIVE', autoRenew: true },
      })
    }
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'SUBSCRIPTION_REACTIVATED',
        resourceType: 'Subscription',
        resourceId: id,
        metadata: JSON.stringify({ plan: sub.plan }),
      },
    })
  } else {
    return badRequest('Unknown action')
  }

  return ok({ subscription: updated })
}

export const GET = withObservability({ name: 'subscriptions.get' }, getHandler)
export const PATCH = withObservability({ name: 'subscriptions.update' }, patchHandler)
