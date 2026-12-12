import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'
import { hashPassword, signSession } from '@/lib/auth'
import { withAuthCookie } from '@/lib/auth-cookies'
import { NextResponse } from 'next/server'
import { generateToken } from '@/lib/auth'
import { withRateLimit } from '@/lib/with-rate-limit'

export const runtime = 'nodejs'

// POST /api/v1/auth/register — create a patient account with real bcrypt-hashed password
// Rate limit: 3 per minute per IP.
async function registerHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({} as any))
    const email = (body.email || '').toString().toLowerCase().trim()
    const name = (body.name || '').toString().trim()
    const phone = (body.phone || '').toString().trim()
    const password = (body.password || '').toString()
    const preferredLanguage = body.preferredLanguage === 'hi' ? 'hi' : 'en'

    if (!email || !name || !phone) return badRequest('email, name, and phone are required')
    if (password.length < 4) return badRequest('Password must be at least 4 characters')

    const existing = await db.user.findUnique({ where: { email } })
    if (existing) return badRequest('Account with that email already exists')

    const existingPhone = await db.user.findUnique({ where: { phone } })
    if (existingPhone) return badRequest('Phone number already registered')

    const passwordHash = await hashPassword(password)
    const referralCode = generateToken(8)

    const user = await db.user.create({
      data: {
        email,
        name,
        phone,
        role: 'PATIENT',
        passwordHash,
        preferredLanguage,
      },
      include: { patient: true, doctor: true, pharmacy: true },
    })

    const patient = await db.patient.create({
      data: {
        userId: user.id,
        city: body.city || null,
        pincode: body.pincode || null,
        state: body.state || null,
        address: body.address || null,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        gender: body.gender || null,
      },
    })

    // Self family member
    await db.familyMember.create({
      data: { patientId: patient.id, name, relationship: 'Self' },
    })

    // Create referral record (so user can invite others)
    await db.referral.create({
      data: {
        code: referralCode,
        referrerId: user.id,
      },
    })

    const session = {
      userId: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
      patientId: patient.id,
    }
    const token = await signSession(session)
    const res = NextResponse.json({ success: true, data: { session, user } })
    withAuthCookie(res, token)

    // Audit
    await db.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        action: 'REGISTER',
        resourceType: 'User',
        resourceId: user.id,
      },
    })

    return res
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withRateLimit({ limit: 3, windowSec: 60, name: 'register', message: 'Too many registration attempts. Please wait a minute.' }, registerHandler)

// GET /api/v1/auth/session — fetch current session user from JWT cookie
export async function GET(req: NextRequest) {
  try {
    // Use async getSession (checks JWT cookie first, falls back to header)
    const { getSession } = await import('@/lib/api')
    const session = await getSession(req)
    if (!session) return ok({ user: null })
    const user = await db.user.findUnique({
      where: { id: session.userId },
      include: { patient: true, doctor: true, pharmacy: true },
    })
    if (!user) return ok({ user: null })
    return ok({ user, session })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
