import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, roleGate } from '@/lib/api'
import { toSafeUser } from '@/lib/safe-user'
import { ROLES } from '@/lib/constants';
import { z } from 'zod'
import { parseBody, documentUrlSchema, phoneStringSchema, recordSchema, scalarSchema, shortTextSchema } from '@/lib/validation'
import { normalizePreferredLanguage } from '@/lib/i18n/registry'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const patchBodySchema = z.object({
  name: shortTextSchema.nullable().optional(),
  phone: z.union([z.literal(''), phoneStringSchema]).nullable().optional(),
  avatarUrl: documentUrlSchema.nullable().optional(),
  preferredLanguage: scalarSchema.nullable().optional(),
  patient: recordSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/profile — current user profile
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN', 'DELIVERY_PARTNER', 'LAB_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const user = await db.user.findUnique({
    where: { id: session.userId },
    include: { patient: true, doctor: true, pharmacy: true },
  })
  if (!user) return notFound('User not found')
  return ok({ user: toSafeUser(user as any), session })
}

// PATCH /api/v1/profile — update profile (basic fields + language)
async function PATCHHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN', 'DELIVERY_PARTNER', 'LAB_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any

  const data: any = {}
  if (body.name) data.name = body.name
  if (body.phone) data.phone = body.phone
  if (body.avatarUrl) data.avatarUrl = body.avatarUrl
  const preferredLanguage = normalizePreferredLanguage(body.preferredLanguage)
  if (preferredLanguage) data.preferredLanguage = preferredLanguage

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
  return ok({ user: toSafeUser(user as any) })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
