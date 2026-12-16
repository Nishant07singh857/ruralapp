// MFA step-up gate for sensitive admin mutations (10/10 GAPS, AppSec).
// Wraps requireAdminMfa() with a SHORT freshness window: a session that
// verified MFA at login 11 hours ago must step up again before approving a
// payout / licence / role change. Enforcement stays env-gated
// (ADMIN_MFA_REQUIRED; production defaults ON fail-closed, explicit
// =false is the documented temporary opt-out until admins enroll);
// when on, missing/stale mfaAt fails closed with a typed 403 the admin UI
// turns into a TOTP/WebAuthn prompt. Step-up itself: POST /auth/mfa/verify
// (TOTP) or /auth/webauthn/authenticate/verify (SUPER_ADMIN passkey) —
// both re-issue the session JWT with a fresh mfaAt claim.

// USAGE (every sensitive admin WRITE, all domains): after requireRole,
//   const mfaGate = adminMfaGate(session, '<action, e.g. approving a registration>')
//   if (mfaGate) return mfaGate
// Applied today on: licence verify routes, settlements approve, admin
// users role-change/create, and (2026-12-16) registration-requests
// approve/reject. Other domains' admin writes (privacy erasure, coupons,
// settlements generate, labs create, reviews) must add the same two lines.
import { fail } from '@/lib/api'
import { requireAdminMfa } from '@/lib/mfa-totp'

export const SENSITIVE_STEP_UP_MAX_AGE_SEC = 30 * 60

/** Returns a 403 response when step-up is required, else null. */
export function adminMfaGate(
  session: { role: string; mfaAt?: number },
  action: string,
) {
  const decision = requireAdminMfa(session, { maxAgeSec: SENSITIVE_STEP_UP_MAX_AGE_SEC })
  if (decision.ok) return null
  return fail(
    {
      code: decision.code,
      message: `MFA step-up required before ${action}. Verify with your authenticator app or passkey, then retry.`,
      details: { stepUp: ['totp', 'webauthn'], maxAgeSec: SENSITIVE_STEP_UP_MAX_AGE_SEC },
    },
    403,
  )
}
