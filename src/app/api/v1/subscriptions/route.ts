import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// Plans (mock for now — stored in code, not in DB)
const PLANS: Record<string, { monthly: number; yearly: number; features: string[] }> = {
  PHARMACY_PRO: {
    monthly: 499,
    yearly: 4999,
    features: [
      'Advanced inventory',
      'Analytics dashboard',
      'Demand prediction (AI)',
      'CRM (customer history)',
      'Reports & exports',
      'Priority support',
    ],
  },
  DOCTOR_PRO: {
    monthly: 299,
    yearly: 2999,
    features: [
      'Appointment management',
      'Prescription management',
      'Patient workflow tools',
      'Analytics',
      'Appointment reminders',
    ],
  },
}

// GET /api/v1/subscriptions — current user's subscriptions + plan catalogue
async function getHandler(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const subscriptions = await db.subscription.findMany({
    where: { userId: session.userId },
    orderBy: { createdAt: 'desc' },
  })

  // The "current" plan is the most recent ACTIVE or CANCELLED (still in cycle)
  const now = new Date()
  const activeOrCancelled = subscriptions.find(
    (s) => (s.status === 'ACTIVE' || s.status === 'CANCELLED') && (s.expiresAt ? s.expiresAt > now : true)
  )

  return ok({
    current: activeOrCancelled || null,
    history: subscriptions,
    plans: PLANS,
  })
}

// POST /api/v1/subscriptions — subscribe to a plan (mock payment)
// Body: { plan, paymentCycle } where plan is PHARMACY_PRO | DOCTOR_PRO,
// paymentCycle is MONTHLY | YEARLY
async function postHandler(req: NextRequest) {
  const session = await requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const plan = (body.plan || '').toString().toUpperCase()
  const paymentCycle = (body.paymentCycle || 'MONTHLY').toString().toUpperCase() === 'YEARLY' ? 'YEARLY' : 'MONTHLY'

  if (!PLANS[plan]) return badRequest('Invalid plan')
  if (plan === 'PHARMACY_PRO' && !['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN'].includes(session.role)) {
    return badRequest('Pharmacy Pro is only available to pharmacy accounts')
  }
  if (plan === 'DOCTOR_PRO' && !['DOCTOR', 'ADMIN'].includes(session.role)) {
    return badRequest('Doctor Pro is only available to doctor accounts')
  }

  // Check for existing active subscription of the same plan
  const existing = await db.subscription.findFirst({
    where: {
      userId: session.userId,
      plan,
      status: 'ACTIVE',
    },
  })
  if (existing) return badRequest('You already have an active subscription to this plan')

  const amount = PLANS[plan][paymentCycle]
  const startedAt = new Date()
  const expiresAt = new Date(startedAt)
  if (paymentCycle === 'MONTHLY') {
    expiresAt.setMonth(expiresAt.getMonth() + 1)
  } else {
    expiresAt.setFullYear(expiresAt.getFullYear() + 1)
  }

  const subscription = await db.subscription.create({
    data: {
      userId: session.userId,
      plan,
      status: 'ACTIVE',
      startedAt,
      expiresAt,
      amount,
      paymentCycle,
      autoRenew: true,
    },
  })

  // Mock payment: notify the user
  await db.notification.create({
    data: {
      userId: session.userId,
      type: 'SUBSCRIPTION_ACTIVATED',
      title: 'Subscription Activated',
      message: `Your ${plan} ${paymentCycle.toLowerCase()} subscription is now active. Thank you!`,
      data: JSON.stringify({ subscriptionId: subscription.id, plan, paymentCycle }),
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'SUBSCRIPTION_CREATED',
      resourceType: 'Subscription',
      resourceId: subscription.id,
      metadata: JSON.stringify({ plan, paymentCycle, amount }),
    },
  })

  return ok({ subscription })
}

export const GET = withObservability({ name: 'subscriptions.list' }, getHandler)
export const POST = withObservability({ name: 'subscriptions.create' }, postHandler)
