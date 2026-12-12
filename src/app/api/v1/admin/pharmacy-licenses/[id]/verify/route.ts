import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { z } from 'zod'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { parseBody, parseParams, idSchema, longTextSchema, documentUrlSchema } from '@/lib/validation'

const postBodySchema = z.object({
  status: z.string().trim().max(100).nullable().optional(),
  reason: longTextSchema.nullable().optional(),
  notes: longTextSchema.nullable().optional(),
  validUntil: z.union([z.string().max(64), z.number()]).nullable().optional(),
  documentUrl: documentUrlSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/admin/pharmacy-licenses/[id]/verify
// Body: { status: 'APPROVED'|'REJECTED', reason?, validUntil?, documentUrl? }
// APPROVED requires a future validUntil (body or on record).
// REJECTED requires a reason. Records verifiedBy/verifiedAt/rejectionReason.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const mfaGate = adminMfaGate(session, 'changing a licence decision')
  if (mfaGate) return mfaGate

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const status = (body.status || '').toString().toUpperCase()
  if (!['APPROVED', 'REJECTED'].includes(status)) {
    return badRequest("status must be 'APPROVED' or 'REJECTED'")
  }
  const reason = (body.reason || body.notes || '').toString().trim() || null
  if (status === 'REJECTED' && !reason) return badRequest('reason is required to reject')

  const licence = await db.pharmacyLicense.findUnique({
    where: { id },
    include: { pharmacy: { select: { userId: true, name: true } } },
  })
  if (!licence) return notFound('Pharmacy licence not found')

  const validUntil = body.validUntil ? new Date(body.validUntil) : licence.validUntil
  if (status === 'APPROVED') {
    if (!validUntil || Number.isNaN(validUntil.getTime())) {
      return badRequest('validUntil (licence expiry) is required to approve')
    }
    if (validUntil.getTime() <= Date.now()) {
      return badRequest('Licence expiry date is in the past; cannot approve')
    }
  }

  const updated = await db.pharmacyLicense.update({
    where: { id },
    data: {
      verificationStatus: status,
      verifiedBy: session.userId,
      verifiedAt: status === 'APPROVED' ? new Date() : null,
      rejectionReason: status === 'REJECTED' ? reason : null,
      ...(body.validUntil ? { validUntil } : {}),
      ...(body.documentUrl ? { documentUrl: body.documentUrl } : {}),
    },
  })

  if (licence.pharmacy?.userId) {
    await db.notification.create({
      data: {
        userId: licence.pharmacy.userId,
        type: 'PHARMACY_LICENCE_VERIFICATION',
        title: status === 'APPROVED' ? 'Pharmacy Licence Approved' : 'Pharmacy Licence Rejected',
        message:
          status === 'APPROVED'
            ? `Licence ${licence.licenseNumber} for ${licence.pharmacy.name} is approved.`
            : `Licence ${licence.licenseNumber} was rejected: ${reason}`,
        data: JSON.stringify({ licenceId: id, status }),
      },
    })
  }
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: status === 'APPROVED' ? 'PHARMACY_LICENCE_APPROVED' : 'PHARMACY_LICENCE_REJECTED',
      resourceType: 'PharmacyLicense',
      resourceId: id,
      metadata: JSON.stringify({ status, reason, licenseNumber: licence.licenseNumber, validUntil }),
    },
  })

  return ok({ pharmacyLicense: updated })
}
