import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'
import { verifyPassword, signSession } from '@/lib/auth'
import { withAuthCookie } from '@/lib/auth-cookies'
import { NextResponse } from 'next/server'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// POST /api/v1/auth/login
// Real JWT login. Accepts email + password, verifies bcrypt hash, sets HTTP-only cookie.
// Falls back to legacy "demo" passwords if passwordHash === 'demo' (seeded users).
// Rate limit: 5 per minute per IP.
async function loginHandler(req: NextRequest) {
  const body = await req.json().catch(() => ({} as any))
  const email = (body.email || '').toString().toLowerCase().trim()
  const password = (body.password || '').toString()
  if (!email || !password) return badRequest('Email and password required')

  // Account-level lockout (managed in DB)
  const user = await db.user.findUnique({
    where: { email },
    include: { patient: true, doctor: true, pharmacy: true },
  })

  if (!user) return unauthorized('No account with that email')

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    return unauthorized('Account locked. Try again in a few minutes.')
  }
  if (!user.active) return unauthorized('Account suspended. Contact support.')

  const valid = await verifyPassword(password, user.passwordHash || '')
  if (!valid) {
    const failed = (user.failedLoginAttempts || 0) + 1
    if (failed >= 5) {
      await db.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: failed, lockedUntil: new Date(Date.now() + 5 * 60 * 1000) },
      })
    } else {
      await db.user.update({ where: { id: user.id }, data: { failedLoginAttempts: failed } })
    }
    return unauthorized('Invalid credentials')
  }

  // Reset failed attempts + update lastLoginAt
  await db.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
  })

  const session = {
    userId: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    pharmacyId: user.pharmacy?.id,
    doctorId: user.doctor?.id,
    patientId: user.patient?.id,
  }
  const token = await signSession(session)

  const res = NextResponse.json({ success: true, data: { session, user } })
  withAuthCookie(res, token)

  // Audit
  await db.auditLog.create({
    data: {
      actorId: user.id,
      actorRole: user.role,
      action: 'LOGIN_SUCCESS',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: req.headers.get('x-forwarded-for') || '',
    },
  })

  return res
}

export const POST = withObservability(
  { name: 'auth.login', readSession: false },
  withRateLimit({ limit: 5, windowSec: 60, name: 'login', message: 'Too many login attempts. Please wait a minute and try again.' }, loginHandler),
)
