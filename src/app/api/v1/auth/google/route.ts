import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { db } from '@/lib/db'
import { fail, ok } from '@/lib/api'
import { withAuthCookie, withRefreshCookie } from '@/lib/auth-cookies'
import { parseBody } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import {
  audit, googleConfig, googleLinkDecision, issueUniversalSession, loadIdentity,
  readGoogleSub, writeGoogleSub,
} from '@/lib/universal-login'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// Google login — OPTIONAL, SECONDARY, env-gated fail-closed
// (GOOGLE_LOGIN_ENABLED=true + GOOGLE_CLIENT_ID; otherwise 503 and the UI
// shows an honest "not active yet" note). Email OTP is the primary
// identity: Google may
// only sign in / link an account that already proved ownership via OTP,
// the Google email must be verified, and the Google subject (`sub`) is
// bound on first link so a recycled email can never take the account over.
// ID tokens are verified against Google's JWKS (iss/aud/exp/signature).
const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))

const bodySchema = z.object({ idToken: z.string().trim().min(20).max(4096) })

async function GETHandler() {
  const cfg = googleConfig()
  return ok({ available: Boolean(cfg), clientId: cfg?.clientId ?? null })
}

async function handler(req: NextRequest) {
  const cfg = googleConfig()
  if (!cfg) {
    return fail({ code: 'GOOGLE_NOT_CONFIGURED', message: 'Google login is not available. Please log in with your email code.' }, 503)
  }
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response

  let claims: Record<string, unknown>
  try {
    const { payload } = await jwtVerify(parsed.data.idToken, GOOGLE_JWKS, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: cfg.clientId,
    })
    claims = payload as Record<string, unknown>
  } catch {
    return fail({ code: 'GOOGLE_TOKEN_INVALID', message: 'Google sign-in failed. Please log in with your email code.' }, 401)
  }

  const sub = typeof claims.sub === 'string' ? claims.sub : ''
  const email = typeof claims.email === 'string' ? claims.email.toLowerCase().trim() : ''
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true'
  if (!sub || !email) {
    return fail({ code: 'GOOGLE_TOKEN_INVALID', message: 'Google sign-in failed. Please log in with your email code.' }, 401)
  }

  const user = await db.user.findUnique({ where: { email }, select: { id: true, isVerified: true, phone: true, active: true } })
  const boundSub = user ? await readGoogleSub(db, user.id).catch(() => null) : null
  const decision = googleLinkDecision({
    profile: { sub, email, emailVerified },
    existingUser: user && user.active ? user : null,
    boundSub,
  })
  if (!decision.ok) {
    const message =
      decision.code === 'GOOGLE_OTP_FIRST'
        ? 'First log in once with the code sent to your email. After that, Google login will work.'
        : 'Google sign-in could not be linked to this account. Please log in with your email code.'
    return fail({ code: decision.code, message }, 403)
  }

  const identity = await loadIdentity(db, user!.id)
  if (!identity) return fail({ code: 'GOOGLE_TOKEN_INVALID', message: 'Please log in with your email code.' }, 401)
  if (decision.action === 'link-and-login') {
    await writeGoogleSub(db, user!.id, sub)
    await audit(db, user!.id, identity.user.role, 'GOOGLE_LINKED', user!.id)
  }
  const issued = await issueUniversalSession(db, identity)
  await audit(db, user!.id, issued.landing.role, 'GOOGLE_LOGIN', user!.id)
  const res = NextResponse.json({
    success: true,
    data: {
      session: issued.session,
      preferredLanguage: (identity.user as any).preferredLanguage ?? null,
      roles: identity.roles,
      mustChangePassword: Boolean((identity.user as any).mustChangePassword),
      landing: { role: issued.landing.role, path: issued.landing.path, view: issued.landing.view },
    },
  })
  withAuthCookie(res, issued.token)
  if (issued.refresh) withRefreshCookie(res, issued.refresh.token)
  return res
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 10, windowSec: 300, name: 'google-login' }, handler))

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
