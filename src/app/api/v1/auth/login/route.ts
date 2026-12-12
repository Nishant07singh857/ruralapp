import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'
import { verifyPassword, signSession } from '@/lib/auth'
import { withAuthCookie } from '@/lib/auth-cookies'
import { NextResponse } from 'next/server'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

async function loginHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({} as any))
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

    if (!user) return unauthorized('No account with that email')

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      return unauthorized('Account locked. Try again in a few minutes.')
    }
    if (!user.active) return unauthorized('Account suspended. Contact support.')

    const valid = await verifyPassword(password, user.passwordHash || '')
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
      return unauthorized('Invalid credentials')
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

    const session = {
      userId: user.id,
      role: user.role, // Legacy primary role for backward compatibility
      roles: roles,    // New enterprise roles array
      name: user.name,
      email: user.email,
      pharmacyId: user.pharmacy?.id,
      doctorId: user.doctor?.id,
      patientId: user.patient?.id,
      labId: user.lab?.id,
    }
    const token = await signSession(session)

    const res = NextResponse.json({ success: true, data: { session, user } })
    withAuthCookie(res, token)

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
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withObservability(
  { name: 'auth.login', readSession: false },
  withRateLimit({ limit: 5, windowSec: 60, name: 'login', message: 'Too many login attempts. Please wait a minute and try again.' }, loginHandler),
)

