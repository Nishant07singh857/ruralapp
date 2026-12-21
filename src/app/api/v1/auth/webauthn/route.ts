// POST /api/v1/auth/webauthn — SUPER_ADMIN passkey ceremonies (10/10 GAPS).
// Body: { action: 'register-options'|'register-verify'|'auth-options'|'auth-verify', ... }
// Env-gated fail-closed (WEBAUTHN_RP_ID + WEBAUTHN_ORIGIN); attestation
// "none" only; real signature verification in src/lib/webauthn.ts.
// Credentials stored as DomainEvent rows (aggregate WebAuthnCredential,
// latest event per credentialId wins) until the dedicated model lands —
// see docs/CONSULT_ASSISTED.md. Successful auth = MFA step-up: the session
// JWT is re-issued with a fresh mfaAt claim (adminMfaGate then passes).
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, roleGate } from '@/lib/api'
import { parseBody, passwordSchema } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { enrollmentStepUpGate, stepUpResponse } from '@/lib/session-stepup'
import {
  webauthnConfig, newChallenge, storeChallenge, consumeChallenge,
  registrationOptions, authenticationOptions, verifyRegistration,
  verifyAuthentication, fromB64url,
} from '@/lib/webauthn'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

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

async function audit(userId: string, role: string, action: string, credentialId?: string) {
  try {
    await db.auditLog.create({
      data: { actorId: userId, actorRole: role, action, resourceType: 'WebAuthnCredential', resourceId: credentialId ?? userId },
    })
  } catch { /* best-effort */ }
}

async function handler(req: NextRequest) {
  const gate = await roleGate(req, ['SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const cfg = webauthnConfig()
  if (!cfg) {
    return fail({ code: 'WEBAUTHN_NOT_CONFIGURED', message: 'Passkeys are not configured (WEBAUTHN_RP_ID / WEBAUTHN_ORIGIN). Use authenticator-app MFA.' }, 503)
  }
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data
  // Enrollment step-up: registering a passkey (an admin step-up factor)
  // requires password re-auth or fresh MFA — never session alone.
  if (body.action === 'register-options' || body.action === 'register-verify') {
    const stepUp = await enrollmentStepUpGate(db, session, body.currentPassword)
    if (stepUp) return stepUp
  }
  const credentials = await loadCredentials(session.userId)

  try {
    if (body.action === 'register-options') {
      const challenge = newChallenge()
      await storeChallenge(session.userId, 'register', challenge)
      return ok({ options: registrationOptions(cfg, { id: session.userId, name: session.email || session.name }, challenge, credentials.map((c) => c.credentialId)) })
    }
    if (body.action === 'register-verify') {
      if (!body.clientDataJSON || !body.attestationObject) return fail({ code: 'BAD_REQUEST', message: 'clientDataJSON and attestationObject required' }, 400)
      const challenge = await consumeChallenge(session.userId, 'register')
      if (!challenge) return fail({ code: 'CHALLENGE_EXPIRED', message: 'Registration challenge expired. Start again.' }, 400)
      const registered = verifyRegistration({
        cfg, expectedChallenge: challenge,
        clientDataJSON: fromB64url(body.clientDataJSON),
        attestationObject: fromB64url(body.attestationObject),
      })
      if (credentials.some((c) => c.credentialId === registered.credentialId)) {
        return fail({ code: 'ALREADY_REGISTERED', message: 'This passkey is already registered.' }, 409)
      }
      await saveCredential(session.userId, { ...registered, label: body.label, registeredAt: new Date().toISOString() })
      await audit(session.userId, session.role, 'WEBAUTHN_REGISTERED', registered.credentialId)
      return ok({ registered: true, credentialId: registered.credentialId })
    }
    if (body.action === 'auth-options') {
      if (credentials.length === 0) return fail({ code: 'NO_CREDENTIAL', message: 'No passkey registered for this account.' }, 404)
      const challenge = newChallenge()
      await storeChallenge(session.userId, 'authenticate', challenge)
      return ok({ options: authenticationOptions(cfg, challenge, credentials.map((c) => c.credentialId)) })
    }
    // auth-verify
    if (!body.credentialId || !body.clientDataJSON || !body.authenticatorData || !body.signature) {
      return fail({ code: 'BAD_REQUEST', message: 'credentialId, clientDataJSON, authenticatorData and signature required' }, 400)
    }
    const stored = credentials.find((c) => c.credentialId === body.credentialId)
    if (!stored) return fail({ code: 'UNKNOWN_CREDENTIAL', message: 'Unknown passkey.' }, 401)
    const challenge = await consumeChallenge(session.userId, 'authenticate')
    if (!challenge) return fail({ code: 'CHALLENGE_EXPIRED', message: 'Authentication challenge expired. Start again.' }, 400)
    const { signCount } = verifyAuthentication({
      cfg, expectedChallenge: challenge,
      clientDataJSON: fromB64url(body.clientDataJSON),
      authenticatorData: fromB64url(body.authenticatorData),
      signature: fromB64url(body.signature),
      storedPublicKeyJwk: stored.publicKeyJwk,
      storedSignCount: stored.signCount,
    })
    await saveCredential(session.userId, { ...stored, signCount })
    await audit(session.userId, session.role, 'WEBAUTHN_VERIFIED', stored.credentialId)
    return stepUpResponse(session, { verified: true, method: 'webauthn' })
  } catch (e) {
    // Verification failures are generic to the client, specific in audit.
    await audit(session.userId, session.role, 'WEBAUTHN_FAILED', body.credentialId)
    return fail({ code: 'WEBAUTHN_VERIFICATION_FAILED', message: 'Passkey verification failed.' }, 401)
  }
}

export const POST = withApiErrorEnvelope(withRateLimit({ failClosed: true, limit: 20, windowSec: 300, name: 'webauthn' }, handler))
