import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// POST /api/v1/notifications/[id]/read
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'DELIVERY_PARTNER'])
  if (!session) return badRequest('Authentication required')
  const n = await db.notification.findUnique({ where: { id } })
  if (!n || n.userId !== session.userId) return notFound('Notification not found')
  await db.notification.update({ where: { id }, data: { read: true } })
  return ok({ ok: true })
}

// POST /api/v1/notifications/read-all
export async function PATCH(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'DELIVERY_PARTNER'])
  if (!session) return badRequest('Authentication required')
  await db.notification.updateMany({ where: { userId: session.userId, read: false }, data: { read: true } })
  return ok({ ok: true })
}
