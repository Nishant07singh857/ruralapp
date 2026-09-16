import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, getSession } from '@/lib/api'

export const runtime = 'nodejs'

// POST /api/v1/auth/register — create a patient account (mock)
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({} as any))
  const email = (body.email || '').toString().toLowerCase().trim()
  const name = (body.name || '').toString().trim()
  const phone = (body.phone || '').toString().trim()
  const password = (body.password || '').toString()
  const preferredLanguage = body.preferredLanguage === 'hi' ? 'hi' : 'en'

  if (!email || !name || !phone) return badRequest('email, name, and phone are required')
  if (password !== 'demo') return badRequest('Password must be "demo" for the demo build')

  const existing = await db.user.findUnique({ where: { email } })
  if (existing) return badRequest('Account with that email already exists')

  const user = await db.user.create({
    data: {
      email,
      name,
      phone,
      role: 'PATIENT',
      passwordHash: 'demo',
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

  // create a "Self" family member
  await db.familyMember.create({
    data: { patientId: patient.id, name, relationship: 'Self' },
  })

  return ok({
    session: {
      userId: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
      patientId: patient.id,
    },
    user,
  })
}

// GET /api/v1/auth/session — fetch current session user (given x-mock-session header)
export async function GET(req: NextRequest) {
  const session = getSession(req)
  if (!session) return ok({ user: null })
  const user = await db.user.findUnique({
    where: { id: session.userId },
    include: { patient: true, doctor: true, pharmacy: true },
  })
  if (!user) return ok({ user: null })
  return ok({ user, session })
}
