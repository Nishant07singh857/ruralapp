import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { withRateLimit } from '@/lib/with-rate-limit'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const registerTokenHandlerBodySchema = z.object({
  token: z.string().max(4096).nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/devices/register-token
// Body: { token: string }
// Saves to User.fcmToken (one device per user for MVP — multi-device could be a separate table).
// Auth required.
async function registerTokenHandler(req: NextRequest) {
  const session = await (await import('@/lib/api')).getSession(req)
  if (!session) return unauthorized('Authentication required')

  const parsedBody = await parseBody(req, registerTokenHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const token = (body.token || '').toString().trim()
  if (!token || token.length < 16) {
    return badRequest('Valid FCM token (16+ chars) required')
  }

  await db.user.update({
    where: { id: session.userId },
    data: { fcmToken: token },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'FCM_TOKEN_REGISTERED',
      resourceType: 'User',
      resourceId: session.userId,
      metadata: JSON.stringify({ tokenPrefix: token.slice(0, 12) }),
    },
  })

  return ok({ ok: true, registered: true })
}

export const POST = withObservability(
  { name: 'devices.registerToken' },
  withRateLimit(
    { limit: 20, windowSec: 60, name: 'register-token', message: 'Too many token registrations. Please wait.' },
    registerTokenHandler,
  ),
)
