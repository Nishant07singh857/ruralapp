// POST /api/v1/auth/sessions/revoke-all — increment User.tokenVersion,
// invalidating every JWT issued before now (once integrator wires the
// tv check into getSession; see src/lib/session-revocation.ts header).
// Fail-closed honesty: if the tokenVersion column is not migrated yet,
// returns 503 instead of pretending sessions were revoked.
// The caller's own session is revoked too — client must log in again.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, unauthorized, requireSession } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { revokeAllSessions } from '@/lib/session-revocation'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
const dbx = db as any

async function handler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  try {
    const { tokenVersion } = await revokeAllSessions(dbx, session.userId)
    try {
      await db.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'SESSIONS_REVOKED_ALL',
          resourceType: 'User',
          resourceId: session.userId,
          metadata: JSON.stringify({ tokenVersion }),
        },
      })
    } catch { /* best-effort */ }
    return ok({ revoked: true, tokenVersion, note: 'All sessions including this one must log in again' })
  } catch {
    return fail(
      {
        code: 'NOT_CONFIGURED',
        message: 'tokenVersion column not migrated yet; sessions were NOT revoked',
      },
      503,
    )
  }
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 5, windowSec: 300, name: 'sessions-revoke-all' }, handler))
