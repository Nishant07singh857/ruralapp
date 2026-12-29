import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail } from '@/lib/api'
import { inactiveLoginState } from '@/lib/registration-verify'
import { verifyPassword, signSession, hashPassword } from '@/lib/auth'
import { withAuthCookie, withRefreshCookie } from '@/lib/auth-cookies'
import { issueUniversalSession, loadIdentity } from '@/lib/universal-login'
import { NextResponse } from 'next/server'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'
import { toSafeUser } from '@/lib/safe-user'
import { z } from 'zod'
import { parseBody, emailSchema, passwordSchema } from '@/lib/validation'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const loginHandlerBodySchema = z.object({
  email: emailSchema,
  password: passwordSchema,
})


export const runtime = 'nodejs'

async function loginHandler(req: NextRequest) {
  try {
    const parsedBody = await parseBody(req, loginHandlerBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const email = (body.email || '').toString().toLowerCase().trim()
    const password = (body.password || '').toString()
    if (!email || !password) return badRequest('Email and password required')

    const user = await db.user.findUnique({
      where: { email },
      include: { 
        patient: true, 
        doctor: true, 
        pharmacy: true,
        lab: true,
        userRoles: { include: { role: true } }
      },
    })

    // Uniform error for unknown email / locked / suspended / wrong password:
    // never reveal whether an account exists or its state.
    if (!user) {
      await hashPassword(password) // burn comparable bcrypt time so timing doesn't reveal account existence
      return fail({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }, 401)
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      return fail({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }, 401)
    }
    const valid = await verifyPassword(password, user.passwordHash || '')
    if (!user.active) {
      // Pending/rejected partners get a clear state ONLY once the
      // password proves it is really them; probing (wrong password)
      // stays uniform "Invalid credentials" — no enumeration.
      // Rejected pehchan: pharmacy/doctor/lab entity verificationStatus
      // REJECTED; delivery/ASHA ke paas woh column nahi, unka rejected
      // REGISTRATION_REJECTED audit row se pata chalta hai (admin
      // decision tx me likha, resourceId = userId).
      let rejected = false
      if (valid) {
        rejected = [user.pharmacy, user.doctor, user.lab]
          .some((entity) => entity?.verificationStatus === 'REJECTED')
        if (!rejected && (user.role === 'DELIVERY_PARTNER' || user.role === 'ASHA_WORKER')) {
          const rejection = await db.auditLog.findFirst({
            where: {
              action: 'REGISTRATION_REJECTED',
              resourceType: user.role === 'ASHA_WORKER' ? 'ASHA' : 'DELIVERY',
              resourceId: user.id,
            },
            select: { id: true },
          })
          rejected = Boolean(rejection)
        }
      }
      const state = inactiveLoginState(valid, rejected)
      if (state) return fail(state, 403)
      return fail({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }, 401)
    }
    if (!valid) {
      const updatedUser = await db.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: { increment: 1 } }
      })
      if (updatedUser.failedLoginAttempts >= 5) {
        await db.user.update({
          where: { id: user.id },
          data: { lockedUntil: new Date(Date.now() + 5 * 60 * 1000) },
        })
      }
      return fail({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }, 401)
    }

    // Enterprise Role Sync: Ensure legacy string role is present in UserRole table
    if (user.role && user.userRoles.length === 0) {
      const dbRole = await db.role.upsert({
        where: { name: user.role },
        update: {},
        create: { name: user.role }
      })
      await db.userRole.create({
        data: { userId: user.id, roleId: dbRole.id }
      })
      // reload userRoles
      user.userRoles = [{ role: dbRole }] as any
    }

    const roles = user.userRoles.map(ur => ur.role.name)

    // Reset failed attempts + update lastLoginAt
    await db.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    })

    // Universal login: active role = last-used (server record), all held
    // roles in claims, rotating refresh cookie. Password stays secondary;
    // mobile OTP needs no password at all.
    const identity = await loadIdentity(db, user.id)
    const issued = identity ? await issueUniversalSession(db, identity) : null
    const session = issued?.session ?? {
      tv: (user as any).tokenVersion ?? 0,
      userId: user.id,
      role: user.role,
      roles: roles,
      name: user.name,
      email: user.email,
      pharmacyId: user.pharmacy?.id,
      doctorId: user.doctor?.id,
      patientId: user.patient?.id,
      labId: user.lab?.id,
      mustChangePassword: Boolean((user as any).mustChangePassword),
    }
    const token = issued?.token ?? (await signSession(session as any))

    const res = NextResponse.json({
      success: true,
      data: {
        session, user: toSafeUser(user as any), roles: identity?.roles ?? roles,
        mustChangePassword: Boolean((user as any).mustChangePassword),
        landing: issued ? { role: issued.landing.role, path: issued.landing.path, view: issued.landing.view } : null,
      },
    })
    withAuthCookie(res, token)
    if (issued?.refresh) withRefreshCookie(res, issued.refresh.token)

    // Audit Log
    await db.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        action: 'LOGIN',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: req.headers.get('x-forwarded-for') || '',
        metadata: JSON.stringify({ roles, device: req.headers.get('user-agent') })
      },
    })

    return res
  } catch (error) {
    log.error({ msg: 'auth/login error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withObservability(
  { name: 'auth.login', readSession: false },
  withRateLimit({ failClosed: true, limit: 30, windowSec: 60, name: 'login', account: { limit: 5, windowSec: 60, fields: ['email'] }, message: 'Too many login attempts. Please wait a minute and try again.' }, loginHandler),
)

