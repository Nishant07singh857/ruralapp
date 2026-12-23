import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { fail } from '@/lib/api'
import { clearAuthCookieResponse, clearRefreshCookie, readCookie, withAuthCookie, withRefreshCookie } from '@/lib/auth-cookies'
import { withRateLimit } from '@/lib/with-rate-limit'
import { signSession } from '@/lib/auth'
import {
  REFRESH_COOKIE_NAME, audit, buildSessionClaims, loadIdentity, readLastRole, rotateRefreshToken,
} from '@/lib/universal-login'
import { resolveLanding } from '@/lib/role-home'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// POST /api/v1/auth/refresh
// Stay logged in on your own device: rotates the long-lived refresh token
// (old token becomes reuse-detectable; presenting it again revokes the
// family) and re-issues the access JWT with role claims RE-READ from the
// DB — role grants/revocations and deactivation apply here at the latest,
// and on every request via getSession. Enumeration-safe generic failure.
async function handler(req: NextRequest) {
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const presented = readCookie(req, REFRESH_COOKIE_NAME)
  const rotated = await rotateRefreshToken(db, presented)
  if (!rotated.ok) {
    const res = fail({ code: rotated.code, message: 'Please log in again.' }, 401)
    clearRefreshCookie(res as NextResponse)
    clearAuthCookieResponse(res as NextResponse)
    return res
  }
  const identity = await loadIdentity(db, rotated.userId)
  if (!identity) {
    const res = fail({ code: 'REFRESH_INVALID', message: 'Please log in again.' }, 401)
    clearRefreshCookie(res as NextResponse)
    return res
  }
  const lastRole = await readLastRole(db, rotated.userId).catch(() => null)
  const landing = resolveLanding({ roles: identity.roles, lastRole, primaryRole: identity.user.role })
  const claims = buildSessionClaims(identity, landing.role, { sid: rotated.refresh.familyId })
  const token = await signSession(claims)
  await audit(db, rotated.userId, landing.role, 'SESSION_REFRESHED', rotated.userId)
  const res = NextResponse.json({
    success: true,
    data: { session: claims, roles: identity.roles, mustChangePassword: Boolean(claims.mustChangePassword), landing: { role: landing.role, path: landing.path, view: landing.view } },
  })
  withAuthCookie(res, token)
  withRefreshCookie(res, rotated.refresh.token)
  return res
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 30, windowSec: 300, name: 'refresh' }, handler))
