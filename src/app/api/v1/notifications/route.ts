import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, roleGate } from '@/lib/api'

export const runtime = 'nodejs'

const NOTIFICATION_ROLES = ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN', 'DELIVERY_PARTNER', 'LAB_ADMIN']

// GET /api/v1/notifications
export async function GET(req: NextRequest) {
  const gate = await roleGate(req, NOTIFICATION_ROLES)
  if (!gate.session) return gate.response
  const notifications = await db.notification.findMany({
    where: { userId: gate.session.userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  const unread = notifications.filter((n) => !n.read).length
  return ok({ items: notifications, unread })
}

// PATCH /api/v1/notifications — mark ALL of the caller's notifications read.
// (Final-audit fix: the topbar has always called this; only GET existed on
// the collection route, so every "mark all read" click 405'd. The per-id
// PATCH under [id]/read is kept for older clients.)
export async function PATCH(req: NextRequest) {
  const gate = await roleGate(req, NOTIFICATION_ROLES)
  if (!gate.session) return gate.response
  const result = await db.notification.updateMany({
    where: { userId: gate.session.userId, read: false },
    data: { read: true },
  })
  return ok({ ok: true, updated: result.count })
}
