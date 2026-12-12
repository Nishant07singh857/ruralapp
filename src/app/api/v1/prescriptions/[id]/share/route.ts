import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, unauthorized, getSession } from '@/lib/api'
import { recordConsentEvent } from '@/lib/consent'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'

export const runtime = 'nodejs'

const bodySchema = z.object({
  granteeType: z.enum(['DOCTOR', 'PHARMACY', 'LAB', 'FAMILY_MEMBER']),
  granteeId: idSchema,
  expiresInDays: z.number().int().min(1).max(365).optional(),
})

// POST /api/v1/prescriptions/[id]/share — patient shares this prescription
// with a doctor/pharmacy/lab/family member. Sharing IS the consent grant:
// creates a PRESCRIPTIONS-scope Consent (checked fresh on every access by
// checkConsent) + ConsentEvent + AuditLog. Revoke via DELETE /consents/[id]
// or the privacy UI; revocation takes effect on the next access attempt.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')
  const parsedParams = parseParams(await params, z.object({ id: idSchema }))
  if (!parsedParams.ok) return parsedParams.response
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const { granteeType, granteeId, expiresInDays } = parsed.data

  const patientId = session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
  if (!patientId) return badRequest('Patient account required')

  const rx = await db.prescription.findUnique({ where: { id: parsedParams.data.id }, select: { id: true, patientId: true } })
  if (!rx || rx.patientId !== patientId) return notFound('Prescription not found')

  // Grantee must exist (and be verified where verification applies).
  if (granteeType === 'DOCTOR') {
    const d = await db.doctor.findUnique({ where: { id: granteeId }, select: { verificationStatus: true } })
    if (!d || d.verificationStatus !== 'APPROVED') return badRequest('Doctor not found or not verified')
  } else if (granteeType === 'PHARMACY') {
    const p = await db.pharmacy.findUnique({ where: { id: granteeId }, select: { verificationStatus: true } })
    if (!p || p.verificationStatus !== 'APPROVED') return badRequest('Pharmacy not found or not verified')
  } else if (granteeType === 'LAB') {
    const l = await db.lab.findUnique({ where: { id: granteeId }, select: { verificationStatus: true } })
    if (!l || l.verificationStatus !== 'APPROVED') return badRequest('Lab not found or not verified')
  } else {
    const fm = await db.familyMember.findUnique({ where: { id: granteeId }, select: { patientId: true } })
    if (!fm || fm.patientId !== patientId) return badRequest('Family member not found')
  }

  const expiresAt = new Date(Date.now() + (expiresInDays ?? 90) * 24 * 3600_000)
  const consent = await db.consent.create({
    data: { patientId, granteeId, granteeType, scope: 'PRESCRIPTIONS', status: 'ACTIVE', expiresAt },
  })
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null
  await recordConsentEvent(consent.id, 'GRANTED', session.userId, ip)
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'PRESCRIPTION_SHARED',
      resourceType: 'Prescription', resourceId: rx.id,
      metadata: JSON.stringify({ granteeType, granteeId, consentId: consent.id, expiresAt: expiresAt.toISOString() }),
      ipAddress: ip,
    },
  })
  return ok({ consent }, 201)
}
