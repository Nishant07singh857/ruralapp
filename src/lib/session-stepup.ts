// Step-up session re-issue: after TOTP/WebAuthn verification, stamp a
// fresh mfaAt claim into a NEW session JWT and set it as the auth cookie.
// (Before this wiring, /auth/mfa/verify returned mfaAt in the body but the
// JWT never carried it, so requireAdminMfa could never pass when enforced.)

import { signSession, setAuthCookie, type SessionPayload } from '@/lib/auth'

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
