import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { ROLES } from '@/lib/constants';

export const runtime = 'nodejs'

// GET /api/v1/profile — current user profile
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'DELIVERY_PARTNER'])
  if (!session) return badRequest('Authentication required')
  const user = await db.user.findUnique({
    where: { id: session.userId },
    include: { patient: true, doctor: true, pharmacy: true },
  })
  if (!user) return badRequest('User not found')
  // Strip sensitive fields before sending to client
  const { passwordHash, otpHash, passwordResetToken, fcmToken, ...safeUser } = user as any
  return ok({ user: safeUser, session })
}

// PATCH /api/v1/profile — update profile (basic fields + language)
export async function PATCH(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')
  const body = await req.json().catch(() => ({} as any))

  const data: any = {}
  if (body.name) data.name = body.name
  if (body.phone) data.phone = body.phone
  if (body.avatarUrl) data.avatarUrl = body.avatarUrl
  if (body.preferredLanguage === 'hi' || body.preferredLanguage === 'en') data.preferredLanguage = body.preferredLanguage

  const user = await db.user.update({ where: { id: session.userId }, data, include: { patient: true, doctor: true, pharmacy: true } })

  // update patient profile fields if provided
  if (session.role === ROLES.PATIENT && session.patientId && body.patient) {
    await db.patient.update({
      where: { id: session.patientId },
      data: {
        address: body.patient.address ?? undefined,
        pincode: body.patient.pincode ?? undefined,
        city: body.patient.city ?? undefined,
        state: body.patient.state ?? undefined,
        dob: body.patient.dob ? new Date(body.patient.dob) : undefined,
        gender: body.patient.gender ?? undefined,
        emergencyContact: body.patient.emergencyContact ?? undefined,
        latitude: body.patient.lat ?? undefined,
        longitude: body.patient.lng ?? undefined,
      },
    })
  }
  return ok({ user })
}
