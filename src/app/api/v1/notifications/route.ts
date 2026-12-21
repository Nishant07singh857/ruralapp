import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, roleGate } from '@/lib/api'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const NOTIFICATION_ROLES = ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN', 'DELIVERY_PARTNER', 'LAB_ADMIN']

// GET /api/v1/notifications
async function GETHandler(req: NextRequest) {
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
async function PATCHHandler(req: NextRequest) {
  const gate = await roleGate(req, NOTIFICATION_ROLES)
  if (!gate.session) return gate.response
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const result = await db.notification.updateMany({
    where: { userId: gate.session.userId, read: false },
    data: { read: true },
  })
  return ok({ ok: true, updated: result.count })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
