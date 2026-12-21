import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, roleGate } from '@/lib/api'
import { z } from 'zod'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { parseBody, parseParams, idSchema, longTextSchema, documentUrlSchema } from '@/lib/validation'
import { evaluateLicenceApproval } from '@/lib/registration-verify'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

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
// APPROVED requires the SAME licence gate as every other approval
// surface (evaluateLicenceApproval): licence number + FUTURE expiry +
// licence document, from the body or on record (HIGH 21 unification).
// REJECTED requires a reason. Records verifiedBy/verifiedAt/rejectionReason.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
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

  let validUntil = body.validUntil ? new Date(body.validUntil) : licence.validUntil
  let documentUrl: string | null = body.documentUrl ?? licence.documentUrl ?? null
  if (status === 'APPROVED') {
    const verdict = evaluateLicenceApproval({
      licenceNumber: licence.licenseNumber,
      licenceExpiryDate: validUntil,
      licenceDocumentUrl: documentUrl,
    })
    if (!verdict.ok) return badRequest(verdict.message, verdict.code)
    validUntil = verdict.licenceExpiryDate
    documentUrl = verdict.licenceDocumentUrl
  }

  const updated = await db.pharmacyLicense.update({
    where: { id },
    data: {
      verificationStatus: status,
      verifiedBy: session.userId,
      verifiedAt: status === 'APPROVED' ? new Date() : null,
      rejectionReason: status === 'REJECTED' ? reason : null,
      ...(body.validUntil ? { validUntil } : {}),
      ...(documentUrl ? { documentUrl } : {}),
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

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
