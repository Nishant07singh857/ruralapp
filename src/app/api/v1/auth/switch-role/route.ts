import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { fail, unauthorized, requireSession } from '@/lib/api'
import { withAuthCookie } from '@/lib/auth-cookies'
import { parseBody } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { canSwitchToRole, resolveLanding } from '@/lib/role-home'
import { audit, buildSessionClaims, loadIdentity, writeLastRole } from '@/lib/universal-login'
import { signSession } from '@/lib/auth'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// POST /api/v1/auth/switch-role { role }
// One-tap role switch WITHOUT re-login. The target role is authorized
// against UserRole rows re-read from the DB — the client's word is never
// trusted. On success a fresh JWT (active role = target, roles = all held)
// is issued, last-used role is persisted server-side (next login/device
// lands in this role's home), and the landing route is returned.
const bodySchema = z.object({ role: z.string().trim().max(40) })

async function handler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  if (session.assistedBy) return fail({ code: 'ASSISTED_SCOPE', message: 'Assisted sessions cannot switch roles.' }, 403)
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response

  const identity = await loadIdentity(db, session.userId)
  if (!identity) return unauthorized()
  const decision = canSwitchToRole(identity.roles, parsed.data.role)
  if (!decision.ok) {
    await audit(db, session.userId, session.role, 'ROLE_SWITCH_DENIED', session.userId, { target: parsed.data.role, code: decision.code })
    return fail({ code: decision.code, message: 'You do not have this role.' }, 403)
  }

  const claims = buildSessionClaims(identity, decision.role, {
    familyMemberId: session.familyMemberId,
    mfaAt: session.mfaAt,
    sid: session.sid,
  })
  const token = await signSession(claims)
  await writeLastRole(db, session.userId, decision.role).catch(() => {})
  await audit(db, session.userId, decision.role, 'ROLE_SWITCHED', session.userId, { from: session.role, to: decision.role })

  const landing = resolveLanding({ roles: identity.roles, activeRole: decision.role, primaryRole: identity.user.role })
  const res = NextResponse.json({
    success: true,
    data: { session: claims, roles: identity.roles, landing: { role: landing.role, path: landing.path, view: landing.view } },
  })
  withAuthCookie(res, token)
  return res
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 30, windowSec: 300, name: 'switch-role' }, handler))
