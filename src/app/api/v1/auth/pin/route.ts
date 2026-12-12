import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { fail, ok, unauthorized, requireSession } from '@/lib/api'
import { readCookie, withAuthCookie, withRefreshCookie } from '@/lib/auth-cookies'
import { parseBody } from '@/lib/validation'
import { withRateLimit } from '@/lib/with-rate-limit'
import { signSession } from '@/lib/auth'
import {
  REFRESH_COOKIE_NAME, audit, buildSessionClaims, evaluateRefresh, hashPin, isValidPinFormat,
  loadIdentity, nextPinState, parseRefreshToken, pinLocked, readLastRole, readPinState,
  readRefreshFamily, rotateRefreshToken, verifyPin, writePinState,
} from '@/lib/universal-login'
import { resolveLanding } from '@/lib/role-home'

export const runtime = 'nodejs'

// POST /api/v1/auth/pin { action: 'set'|'verify'|'remove', pin?, currentPin? }
// Optional PIN unlock for your own device. The PIN is bcrypt-hashed, never
// stored or returned in plain text, and 5 wrong tries lock it for 15
// minutes. Verify works with the long-lived refresh cookie (access JWT
// expired) and ROTATES the refresh token on success — a PIN alone, with
// no device refresh token, can never create a session. Set/remove need a
// live session; changing an existing PIN needs the current PIN.
const bodySchema = z.object({
  action: z.enum(['set', 'verify', 'remove']),
  pin: z.string().trim().max(6).optional(),
  currentPin: z.string().trim().max(6).optional(),
})

async function handler(req: NextRequest) {
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const { action, pin, currentPin } = parsed.data
  const session = await requireSession(req)

  if (action === 'set' || action === 'remove') {
    if (!session) return unauthorized()
    if (session.assistedBy) return fail({ code: 'ASSISTED_SCOPE', message: 'Assisted sessions cannot change the PIN.' }, 403)
    const state = await readPinState(db, session.userId)
    if (state.pinHash) {
      if (!currentPin || !(await verifyPin(currentPin, state.pinHash))) {
        return fail({ code: 'PIN_CURRENT_WRONG', message: 'Current PIN is wrong.' }, 401)
      }
    }
    if (action === 'remove') {
      await writePinState(db, session.userId, { pinHash: null, failures: 0, lockedUntil: null })
      await audit(db, session.userId, session.role, 'PIN_REMOVED', session.userId)
      return ok({ pinSet: false })
    }
    if (!isValidPinFormat(pin)) {
      return fail({ code: 'PIN_WEAK', message: 'Choose a 4 to 6 digit PIN. Do not use 1234 or the same digit again and again.' }, 400)
    }
    await writePinState(db, session.userId, { pinHash: await hashPin(pin), failures: 0, lockedUntil: null })
    await audit(db, session.userId, session.role, 'PIN_SET', session.userId)
    return ok({ pinSet: true })
  }

  // verify / unlock
  if (!pin || !/^\d{4,6}$/.test(pin)) return fail({ code: 'PIN_WRONG', message: 'Wrong PIN. Please try again.' }, 401)

  // Identify the device: live session, else the refresh family (peek only —
  // rotation happens after the PIN passes, so wrong PINs cannot burn it).
  let userId = session?.userId ?? null
  const presentedRefresh = readCookie(req, REFRESH_COOKIE_NAME)
  if (!userId) {
    const parsedToken = parseRefreshToken(presentedRefresh)
    if (!parsedToken) return fail({ code: 'PIN_UNLOCK_UNAVAILABLE', message: 'Please log in with OTP.' }, 401)
    const record = await readRefreshFamily(db, parsedToken.familyId)
    const decision = evaluateRefresh(record, parsedToken.hash)
    if (!decision.ok || !record) return fail({ code: 'PIN_UNLOCK_UNAVAILABLE', message: 'Please log in with OTP.' }, 401)
    userId = record.userId
  }

  const state = await readPinState(db, userId)
  if (!state.pinHash) return fail({ code: 'PIN_NOT_SET', message: 'No PIN is set. Please log in with OTP.' }, 401)
  if (pinLocked(state)) {
    return fail({ code: 'PIN_LOCKED', message: 'Too many wrong PIN tries. Please wait 15 minutes or log in with OTP.' }, 429)
  }
  const valid = await verifyPin(pin, state.pinHash)
  const next = nextPinState(state, valid)
  await writePinState(db, userId, next)
  if (!valid) {
    await audit(db, userId, session?.role ?? null, 'PIN_VERIFY_FAILED', userId, { failures: next.failures })
    return fail(
      pinLocked(next)
        ? { code: 'PIN_LOCKED', message: 'Too many wrong PIN tries. Please wait 15 minutes or log in with OTP.' }
        : { code: 'PIN_WRONG', message: 'Wrong PIN. Please try again.' },
      pinLocked(next) ? 429 : 401,
    )
  }

  const identity = await loadIdentity(db, userId)
  if (!identity) return unauthorized()
  const lastRole = await readLastRole(db, userId).catch(() => null)
  const landing = resolveLanding({ roles: identity.roles, activeRole: session?.role, lastRole, primaryRole: identity.user.role })
  const claims = buildSessionClaims(identity, landing.role, {
    familyMemberId: session?.familyMemberId,
    pinUnlockedAt: Math.floor(Date.now() / 1000),
  })
  const token = await signSession(claims)
  const res = NextResponse.json({
    success: true,
    data: { session: claims, roles: identity.roles, landing: { role: landing.role, path: landing.path, view: landing.view } },
  })
  withAuthCookie(res, token)
  // Rotate the device refresh token on unlock (when present).
  if (presentedRefresh) {
    const rotated = await rotateRefreshToken(db, presentedRefresh)
    if (rotated.ok) withRefreshCookie(res, rotated.refresh.token)
  }
  await audit(db, userId, landing.role, 'PIN_UNLOCKED', userId)
  return res
}

export const POST = withRateLimit({ failClosed: true, limit: 10, windowSec: 300, name: 'pin' }, handler)
