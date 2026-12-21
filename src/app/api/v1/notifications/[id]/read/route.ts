import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/notifications/[id]/read
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN', 'DELIVERY_PARTNER', 'LAB_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const n = await db.notification.findUnique({ where: { id } })
  if (!n || n.userId !== session.userId) return notFound('Notification not found')
  await db.notification.update({ where: { id }, data: { read: true } })
  return ok({ ok: true })
}

// PATCH /api/v1/notifications/[id]/read — legacy alias for mark-all-read;
// canonical handler is PATCH /api/v1/notifications (collection route).
async function PATCHHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN', 'DELIVERY_PARTNER', 'LAB_ADMIN'])
  if (!gate.session) return gate.response
  const result = await db.notification.updateMany({ where: { userId: gate.session.userId, read: false }, data: { read: true } })
  return ok({ ok: true, updated: result.count })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
