// Step-up session re-issue: after TOTP/WebAuthn verification, stamp a
// fresh mfaAt claim into a NEW session JWT and set it as the auth cookie.
// (Before this wiring, /auth/mfa/verify returned mfaAt in the body but the
// JWT never carried it, so requireAdminMfa could never pass when enforced.)

import { signSession, setAuthCookie, verifyPassword, type SessionPayload } from '@/lib/auth'
import { fail } from '@/lib/api'

export async function stepUpResponse<T extends Record<string, unknown>>(
  session: SessionPayload,
  body: T,
): Promise<Response> {
  const mfaAt = Math.floor(Date.now() / 1000)
  const { iat: _iat, exp: _exp, iss: _iss, sub: _sub, ...claims } = session as Record<string, unknown>
  const token = await signSession({ ...(claims as object), mfaAt } as never)
  return new Response(JSON.stringify({ success: true, data: { ...body, mfaAt } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': setAuthCookie(token) },
  })
}

// ---------------------------------------------------------------------------
// Enrollment step-up (security fix 2026-12-16): enrolling a NEW MFA factor
// or passkey from a bare session lets a hijacked session persist itself by
// registering the attacker's factor and then passing adminMfaGate.
// Enrollment therefore requires a step-up proof:
//   * current-password re-authentication (verified by the route), or
//   * a fresh MFA step-up claim (mfaAt within SENSITIVE window), or
//   * for NON-admin unlock passkeys on passwordless (OTP-only) accounts: a
//     fresh PIN/biometric unlock claim or a just-issued session (<=10 min,
//     i.e. the user has only just proved OTP possession to log in).
// Admin/super-admin enrollment never accepts session freshness alone —
// the credential being enrolled is itself an admin step-up factor.
// Pure decision; routes verify the password and pass passwordVerified.
// ---------------------------------------------------------------------------

export const ENROLLMENT_STEP_UP_MAX_AGE_SEC = 30 * 60
export const ENROLLMENT_FRESH_SESSION_MAX_AGE_SEC = 10 * 60

export interface EnrollmentStepUpInput {
  role: string
  hasPassword: boolean
  passwordVerified: boolean
  mfaAt?: number
  pinUnlockedAt?: number
  /** Session issued-at (epoch sec) from the JWT. */
  iat?: number
  nowSec?: number
}

export type EnrollmentStepUpVerdict =
  | { ok: true; via: 'password' | 'mfa' | 'pin-unlock' | 'fresh-session' }
  | { ok: false; code: 'STEP_UP_REQUIRED'; message: string }

function fresh(claim: number | undefined, nowSec: number, maxAgeSec: number): boolean {
  return (
    typeof claim === 'number' &&
    Number.isFinite(claim) &&
    claim <= nowSec + 60 &&
    nowSec - claim <= maxAgeSec
  )
}

export function evaluateEnrollmentStepUp(input: EnrollmentStepUpInput): EnrollmentStepUpVerdict {
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000)
  if (input.passwordVerified) return { ok: true, via: 'password' }
  if (fresh(input.mfaAt, nowSec, ENROLLMENT_STEP_UP_MAX_AGE_SEC)) return { ok: true, via: 'mfa' }
  const isAdmin = input.role === 'ADMIN' || input.role === 'SUPER_ADMIN'
  if (!isAdmin && !input.hasPassword) {
    if (fresh(input.pinUnlockedAt, nowSec, ENROLLMENT_STEP_UP_MAX_AGE_SEC)) {
      return { ok: true, via: 'pin-unlock' }
    }
    if (fresh(input.iat, nowSec, ENROLLMENT_FRESH_SESSION_MAX_AGE_SEC)) {
      return { ok: true, via: 'fresh-session' }
    }
  }
  return {
    ok: false,
    code: 'STEP_UP_REQUIRED',
    message: input.hasPassword
      ? 'Re-enter your current password to add a new security factor.'
      : 'Step-up verification required before adding a new security factor. Log in again, then retry.',
  }
}

/**
 * Route helper: returns a 403 STEP_UP_REQUIRED response when enrollment
 * step-up proof is missing/wrong, else null. `currentPassword` comes from
 * the request body; it is verified against the stored hash and never
 * logged/audited.
 */
export async function enrollmentStepUpGate(
  db: { user: { findUnique: (args: never) => Promise<{ passwordHash: string | null } | null> } },
  session: { userId: string; role: string; mfaAt?: number; pinUnlockedAt?: number; iat?: number },
  currentPassword: string | undefined,
) {
  const user = await (db.user.findUnique as (a: unknown) => Promise<{ passwordHash: string | null } | null>)({
    where: { id: session.userId },
    select: { passwordHash: true },
  })
  const hasPassword = Boolean(user?.passwordHash)
  const passwordVerified = Boolean(
    hasPassword && currentPassword && (await verifyPassword(currentPassword, user!.passwordHash!)),
  )
  const verdict = evaluateEnrollmentStepUp({
    role: session.role,
    hasPassword,
    passwordVerified,
    mfaAt: session.mfaAt,
    pinUnlockedAt: session.pinUnlockedAt,
    iat: session.iat,
  })
  if (verdict.ok) return null
  return fail(
    { code: verdict.code, message: verdict.message, details: { stepUp: ['current-password', 'mfa'] } },
    403,
  )
}
