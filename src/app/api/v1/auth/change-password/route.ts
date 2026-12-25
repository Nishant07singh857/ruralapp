import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { badRequest, fail, unauthorized, requireSession } from '@/lib/api'
import { hashPassword, signSession, verifyPassword } from '@/lib/auth'
import { withAuthCookie, withRefreshCookie } from '@/lib/auth-cookies'
import { issueRefreshFamily, revokeAllRefreshFamilies } from '@/lib/universal-login'
import { validateNewPassword } from '@/lib/admin-create-user'
import { withRateLimit } from '@/lib/with-rate-limit'
import { z } from 'zod'
import { parseBody, passwordSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const schema = z.object({
  currentPassword: passwordSchema,
  newPassword: passwordSchema,
})

// POST /api/v1/auth/change-password { currentPassword, newPassword }
// The one API a mustChangePassword session may call (plus logout/refresh/
// universal): verifies the temporary password, sets the user's own,
// clears the flag, revokes every other session (tokenVersion++) and
// re-issues this session with mustChangePassword=false. Also works as a
// voluntary password change for normal sessions.
async function handler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  if (session.assistedBy) return fail({ code: 'ASSISTED_SCOPE', message: 'Assisted sessions cannot change the password.' }, 403)
  const parsed = await parseBody(req, schema)
  if (!parsed.ok) return parsed.response
  const { currentPassword, newPassword } = parsed.data

  const user = await db.user.findUnique({ where: { id: session.userId } })
  if (!user || !user.active) return unauthorized()
  if (!user.passwordHash) {
    return badRequest('No password is set on this account. Use forgot-password to set one.')
  }
  const valid = await verifyPassword(currentPassword, user.passwordHash)
  if (!valid) return fail({ code: 'CURRENT_PASSWORD_WRONG', message: 'Current password is incorrect' }, 403)

  const verdict = validateNewPassword(newPassword, currentPassword)
  if (!verdict.ok) return fail({ code: verdict.code, message: verdict.message }, 400)

  const passwordHash = await hashPassword(newPassword)
  const updated = await db.user.update({
    where: { id: user.id },
    data: {
      passwordHash,
      mustChangePassword: false,
      passwordResetToken: null,
      passwordResetExpiry: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: { increment: 1 },
    } as any,
    select: { id: true, role: true, name: true, email: true, tokenVersion: true } as any,
  })

  await db.auditLog.create({
    data: {
      actorId: user.id,
      actorRole: user.role,
      action: (user as any).mustChangePassword ? 'TEMP_PASSWORD_CHANGED' : 'PASSWORD_CHANGED',
      resourceType: 'User',
      resourceId: user.id,
    },
  }).catch(() => {})

  // Kill every old refresh family (tv bump alone is undone by a retained
  // refresh cookie), then start a fresh family for THIS device only.
  await revokeAllRefreshFamilies(db, user.id).catch(() => 0)
  const refresh = await issueRefreshFamily(db, user.id).catch(() => null)
  // Fresh session for THIS device only; the tv bump killed all others
  // (including any session still holding the temporary password).
  // Drop the old jti/sid: new token, new device session (sid = the
  // fresh refresh family, so logout can denylist it).
  const { iat: _iat, exp: _exp, jti: _jti, sid: _sid, ...claims } = session as any
  const newSession = {
    ...claims,
    tv: (updated as any).tokenVersion ?? ((user as any).tokenVersion ?? 0) + 1,
    mustChangePassword: false,
    ...(refresh ? { sid: refresh.familyId } : {}),
  }
  const token = await signSession(newSession)
  const res = NextResponse.json({
    success: true,
    data: { ok: true, mustChangePassword: false, session: newSession },
  })
  withAuthCookie(res, token)
  if (refresh) withRefreshCookie(res, refresh.token)
  return res
}

export const POST = withApiErrorEnvelope(withRateLimit(
  { failClosed: true, limit: 5, windowSec: 60, name: 'change-password', message: 'Too many attempts. Please wait a minute.' },
  handler,
))
