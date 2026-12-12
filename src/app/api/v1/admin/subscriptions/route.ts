import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// GET /api/v1/admin/subscriptions — list ALL subscriptions (admin only)
async function getHandler(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const subscriptions = await db.subscription.findMany({
    include: { user: { select: { name: true, email: true, role: true } } },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })

  return ok({
    items: subscriptions.map((s) => ({
      id: s.id,
      userId: s.userId,
      userName: s.user?.name || '—',
      userEmail: s.user?.email || '—',
      userRole: s.user?.role || '—',
      plan: s.plan,
      status: s.status,
      paymentCycle: s.paymentCycle,
      amount: s.amount,
      autoRenew: s.autoRenew,
      startedAt: s.startedAt,
      expiresAt: s.expiresAt,
      createdAt: s.createdAt,
    })),
    total: subscriptions.length,
  })
}

export const GET = withObservability({ name: 'admin.subscriptions.list' }, getHandler)
