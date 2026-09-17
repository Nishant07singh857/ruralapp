import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// GET /api/v1/subscriptions/[id] — fetch a single subscription (owner only)
async function getHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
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

// PATCH /api/v1/subscriptions/[id] — cancel a subscription (sets status
// CANCELLED, expiresAt end of cycle so the user keeps access until renewal
// would have happened). Also supports reactivating (status ACTIVE).
async function patchHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const action = body.action || 'cancel'

  const sub = await db.subscription.findUnique({ where: { id } })
  if (!sub) return notFound('Subscription not found')
  if (sub.userId !== session.userId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    return badRequest('Access denied')
  }
  if (sub.status !== 'ACTIVE') return badRequest('Only active subscriptions can be modified')

  let updated: any
  if (action === 'cancel') {
    updated = await db.subscription.update({
      where: { id },
      data: { status: 'CANCELLED', autoRenew: false },
    })
    await db.notification.create({
      data: {
        userId: sub.userId,
        type: 'SUBSCRIPTION_CANCELLED',
        title: 'Subscription Cancelled',
        message: `Your ${sub.plan} subscription has been cancelled. Access continues until ${sub.expiresAt ? new Date(sub.expiresAt).toLocaleDateString() : 'end of cycle'}.`,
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
    updated = await db.subscription.update({
      where: { id },
      data: { status: 'ACTIVE', autoRenew: true },
    })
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
