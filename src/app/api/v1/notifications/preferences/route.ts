import { NextRequest } from 'next/server'
import { z } from 'zod'
import { ok, badRequest, getSession, unauthorized } from '@/lib/api'
import { parseBody } from '@/lib/validation'
import { getPreferences, setPreferences } from '@/lib/notifications/preferences'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// Notification preferences / opt-out (audit item 59). Any signed-in role
// may manage their own: marketing on/off + push channel on/off.
// Transactional messages (OTP, order, care) are never affected.

const patchSchema = z.object({
  marketingOptedOut: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
})

// GET /api/v1/notifications/preferences
async function GETHandler(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')
  const prefs = await getPreferences(session.userId)
  if (!prefs) return badRequest('User not found')
  return ok({ preferences: prefs, transactionalAlwaysOn: true })
}

// PATCH /api/v1/notifications/preferences
// Body: { marketingOptedOut?: boolean, pushEnabled?: boolean }
async function PATCHHandler(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')
  const parsed = await parseBody(req, patchSchema)
  if (!parsed.ok) return parsed.response
  const { marketingOptedOut, pushEnabled } = parsed.data
  if (marketingOptedOut === undefined && pushEnabled === undefined) {
    return badRequest('Nothing to update')
  }
  const prefs = await setPreferences(session.userId, { marketingOptedOut, pushEnabled })
  const { db } = await import('@/lib/db')
  await db.auditLog
    .create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'NOTIFICATION_PREFERENCES_UPDATED',
        resourceType: 'User',
        resourceId: session.userId,
        metadata: JSON.stringify(prefs),
      },
    })
    .catch(() => undefined)
  return ok({ preferences: prefs, transactionalAlwaysOn: true })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
