import { NextRequest } from 'next/server'
import { createHmac } from 'crypto'
import { db } from '@/lib/db'
import { ok, notFound, fail, getSession } from '@/lib/api'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/orders/[id]/channel-grant
// Mints a short-lived HMAC grant for subscribing to the realtime
// `order:<id>` channel. The realtime mini-service has no DB access, so
// ownership is checked HERE (patient / fulfilling pharmacy / assigned
// delivery partner / admin) and the grant binds userId + channel + expiry.
// Client flow: POST here, then socket.emit('subscribe', { channel, grant }).
// Secret: REALTIME_CHANNEL_GRANT_SECRET, falling back to JWT_SECRET; the
// same value must be set in the realtime service. Fail closed if unset.

const GRANT_TTL_SEC = 15 * 60

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const secret = process.env.REALTIME_CHANNEL_GRANT_SECRET || process.env.JWT_SECRET
  if (!secret) {
    return fail(
      { code: 'REALTIME_NOT_CONFIGURED', message: 'Realtime channel grants are not configured' },
      503,
    )
  }

  const order = await db.order.findUnique({
    where: { id },
    select: {
      id: true, patientId: true, pharmacyId: true,
      pharmacy: { select: { userId: true } },
      delivery: { select: { partnerId: true } },
    },
  })
  if (!order) return notFound('Order not found')

  let allowed = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  if (!allowed && session.role === 'PATIENT') {
    const patientId =
      session.patientId ||
      (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    allowed = !!patientId && order.patientId === patientId
  }
  if (!allowed && (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST')) {
    allowed = session.pharmacyId === order.pharmacyId || order.pharmacy?.userId === session.userId
    if (!allowed) {
      const member = await db.pharmacyMember.findUnique({
        where: { pharmacyId_userId: { pharmacyId: order.pharmacyId, userId: session.userId } },
        select: { id: true },
      })
      allowed = !!member
    }
  }
  if (!allowed && session.role === 'DELIVERY_PARTNER') {
    allowed = order.delivery?.partnerId === session.userId
  }
  if (!allowed) return notFound('Order not found')

  const channel = `order:${id}`
  const exp = Math.floor(Date.now() / 1000) + GRANT_TTL_SEC
  const payload = b64url(JSON.stringify({ sub: session.userId, channel, exp }))
  const signature = b64url(createHmac('sha256', secret).update(`v1.${payload}`).digest())
  return ok({ channel, grant: `v1.${payload}.${signature}`, expiresAt: new Date(exp * 1000).toISOString() })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
