import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { fail, ok, unauthorized, requireSession } from '@/lib/api'
import { readCookie, withAuthCookie, withRefreshCookie } from '@/lib/auth-cookies'
import { parseBody, passwordSchema } from '@/lib/validation'
import { enrollmentStepUpGate } from '@/lib/session-stepup'
import { withRateLimit } from '@/lib/with-rate-limit'
import { signSession } from '@/lib/auth'
import {
  authenticationOptions, consumeChallenge, fromB64url, newChallenge, registrationOptions,
  storeChallenge, verifyAuthentication, verifyRegistration, webauthnConfig,
} from '@/lib/webauthn'
import {
  REFRESH_COOKIE_NAME, audit, buildSessionClaims, evaluateRefresh, loadIdentity,
  parseRefreshToken, readLastRole, readRefreshFamily, rotateRefreshToken,
} from '@/lib/universal-login'
import { resolveLanding } from '@/lib/role-home'

export const runtime = 'nodejs'

// POST /api/v1/auth/unlock-webauthn — biometric/passkey unlock for EVERY
// role (the /auth/webauthn route remains the SUPER_ADMIN MFA step-up).
// Env-gated fail-closed (WEBAUTHN_RP_ID + WEBAUTHN_ORIGIN). Registration
// needs a live session; unlock needs the device refresh cookie to identify
// the account, then a real WebAuthn assertion (UV required) rotates the
// refresh token and re-issues the session. Credentials share the
// DomainEvent store with the admin route (aggregate WebAuthnCredential).
const bodySchema = z.object({
  action: z.enum(['register-options', 'register-verify', 'auth-options', 'auth-verify']),
  credentialId: z.string().max(512).optional(),
  clientDataJSON: z.string().max(8192).optional(),
  attestationObject: z.string().max(65536).optional(),
  authenticatorData: z.string().max(8192).optional(),
  signature: z.string().max(8192).optional(),
  label: z.string().trim().max(80).optional(),
  currentPassword: passwordSchema.optional(),
})

interface StoredCredential {
  credentialId: string
  publicKeyJwk: Record<string, string>
  signCount: number
  label?: string
  registeredAt: string
}

async function loadCredentials(userId: string): Promise<StoredCredential[]> {
  const events = await db.domainEvent.findMany({
    where: { aggregateType: 'WebAuthnCredential', actorId: userId },
    orderBy: { createdAt: 'asc' },
    take: 200,
  })
  const byId = new Map<string, StoredCredential>()
  for (const e of events) {
    try {
      const payload = JSON.parse(e.payload) as StoredCredential & { revoked?: boolean }
      if (payload.revoked) byId.delete(payload.credentialId)
      else byId.set(payload.credentialId, payload)
    } catch { /* skip malformed */ }
  }
  return [...byId.values()]
}

async function saveCredential(userId: string, cred: StoredCredential) {
  await db.domainEvent.create({
    data: {
      eventType: 'WEBAUTHN_CREDENTIAL_UPSERTED',
      aggregateType: 'WebAuthnCredential',
      aggregateId: cred.credentialId,
      payload: JSON.stringify(cred),
      actorId: userId,
    },
  })
}

async function handler(req: NextRequest) {
  const cfg = webauthnConfig()
  if (!cfg) {
    return fail({ code: 'WEBAUTHN_NOT_CONFIGURED', message: 'Fingerprint/face unlock is not available. Please log in with OTP or PIN.' }, 503)
  }
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data
  const session = await requireSession(req)
  if (session?.assistedBy) return fail({ code: 'ASSISTED_SCOPE', message: 'Assisted sessions cannot use biometric unlock.' }, 403)

  // Identify the account: live session, else device refresh family.
  let userId = session?.userId ?? null
  const presentedRefresh = readCookie(req, REFRESH_COOKIE_NAME)
  if (!userId && presentedRefresh) {
    const parsedToken = parseRefreshToken(presentedRefresh)
    const record = parsedToken ? await readRefreshFamily(db, parsedToken.familyId) : null
    if (record && parsedToken && evaluateRefresh(record, parsedToken.hash).ok) userId = record.userId
  }
  if (!userId) return unauthorized('Please log in with OTP first.')
  if ((body.action === 'register-options' || body.action === 'register-verify') && !session) {
    return unauthorized('Log in first, then add fingerprint/face unlock.')
  }
  // Enrollment step-up: adding an unlock passkey (shared credential store
  // with the admin step-up route) requires password re-auth / fresh MFA,
  // or — passwordless OTP accounts only — fresh PIN unlock / just-logged-in
  // session. A hijacked old session alone cannot enroll a new factor.
  if (body.action === 'register-options' || body.action === 'register-verify') {
    const stepUp = await enrollmentStepUpGate(db, session!, body.currentPassword)
    if (stepUp) return stepUp
  }

  const credentials = await loadCredentials(userId)
  try {
    if (body.action === 'register-options') {
      const challenge = newChallenge()
      await storeChallenge(userId, 'register', challenge)
      return ok({
        options: registrationOptions(cfg, { id: userId, name: session!.email || session!.name }, challenge, credentials.map((c) => c.credentialId)),
      })
    }
    if (body.action === 'register-verify') {
      if (!body.clientDataJSON || !body.attestationObject) return fail({ code: 'BAD_REQUEST', message: 'clientDataJSON and attestationObject required' }, 400)
      const challenge = await consumeChallenge(userId, 'register')
      if (!challenge) return fail({ code: 'CHALLENGE_EXPIRED', message: 'Please try again.' }, 400)
      const registered = verifyRegistration({
        cfg, expectedChallenge: challenge,
        clientDataJSON: fromB64url(body.clientDataJSON),
        attestationObject: fromB64url(body.attestationObject),
      })
      if (credentials.some((c) => c.credentialId === registered.credentialId)) {
        return fail({ code: 'ALREADY_REGISTERED', message: 'This fingerprint/face unlock is already added.' }, 409)
      }
      await saveCredential(userId, { ...registered, label: body.label, registeredAt: new Date().toISOString() })
      await audit(db, userId, session!.role, 'WEBAUTHN_UNLOCK_REGISTERED', registered.credentialId)
      return ok({ registered: true })
    }
    if (body.action === 'auth-options') {
      if (credentials.length === 0) return fail({ code: 'NO_CREDENTIAL', message: 'Fingerprint/face unlock is not set up on this account.' }, 404)
      const challenge = newChallenge()
      await storeChallenge(userId, 'authenticate', challenge)
      return ok({ options: authenticationOptions(cfg, challenge, credentials.map((c) => c.credentialId)) })
    }
    // auth-verify = unlock
    if (!body.credentialId || !body.clientDataJSON || !body.authenticatorData || !body.signature) {
      return fail({ code: 'BAD_REQUEST', message: 'credentialId, clientDataJSON, authenticatorData and signature required' }, 400)
    }
    const stored = credentials.find((c) => c.credentialId === body.credentialId)
    if (!stored) return fail({ code: 'UNKNOWN_CREDENTIAL', message: 'Fingerprint/face unlock failed. Please log in with OTP.' }, 401)
    const challenge = await consumeChallenge(userId, 'authenticate')
    if (!challenge) return fail({ code: 'CHALLENGE_EXPIRED', message: 'Please try again.' }, 400)
    const { signCount } = verifyAuthentication({
      cfg, expectedChallenge: challenge,
      clientDataJSON: fromB64url(body.clientDataJSON),
      authenticatorData: fromB64url(body.authenticatorData),
      signature: fromB64url(body.signature),
      storedPublicKeyJwk: stored.publicKeyJwk,
      storedSignCount: stored.signCount,
    })
    await saveCredential(userId, { ...stored, signCount })
    const identity = await loadIdentity(db, userId)
    if (!identity) return unauthorized()
    const lastRole = await readLastRole(db, userId).catch(() => null)
    const landing = resolveLanding({ roles: identity.roles, lastRole, primaryRole: identity.user.role })
    const claims = buildSessionClaims(identity, landing.role, { pinUnlockedAt: Math.floor(Date.now() / 1000) })
    const token = await signSession(claims)
    const res = NextResponse.json({
      success: true,
      data: { session: claims, roles: identity.roles, landing: { role: landing.role, path: landing.path, view: landing.view } },
    })
    withAuthCookie(res, token)
    if (presentedRefresh) {
      const rotated = await rotateRefreshToken(db, presentedRefresh)
      if (rotated.ok) withRefreshCookie(res, rotated.refresh.token)
    }
    await audit(db, userId, landing.role, 'WEBAUTHN_UNLOCKED', stored.credentialId)
    return res
  } catch {
    await audit(db, userId, session?.role ?? null, 'WEBAUTHN_UNLOCK_FAILED', body.credentialId)
    return fail({ code: 'WEBAUTHN_VERIFICATION_FAILED', message: 'Fingerprint/face unlock failed. Please log in with OTP.' }, 401)
  }
}

export const POST = withRateLimit({ failClosed: true, limit: 20, windowSec: 300, name: 'unlock-webauthn' }, handler)
