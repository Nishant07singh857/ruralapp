import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { licenceNumberOf } from '@/lib/licence'
import { z } from 'zod'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { parseBody, parseParams, idSchema, longTextSchema, shortTextSchema, documentUrlSchema } from '@/lib/validation'

const postBodySchema = z.object({
  status: z.string().trim().max(100).nullable().optional(),
  reason: longTextSchema.nullable().optional(),
  notes: longTextSchema.nullable().optional(),
  licenceNumber: shortTextSchema.nullable().optional(),
  licenceExpiryDate: z.union([z.string().max(64), z.number()]).nullable().optional(),
  licenceDocumentUrl: documentUrlSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/admin/pharmacies/[id]/verify
// Body: { status: 'APPROVED'|'REJECTED', reason?, licenceNumber?,
//          licenceExpiryDate?, licenceDocumentUrl? }
// APPROVED requires a licence number and a future licence expiry date
// (from the body or already on record) — approving without them would
// let an unlicensed pharmacy trade. REJECTED requires a reason.
// Records verifiedBy/verifiedAt/rejectionReason and audits the decision.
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

  const entity = await db.pharmacy.findUnique({ where: { id } })
  if (!entity) return notFound('Pharmacy not found')

  const licenceNumber = (body.licenceNumber || '').toString().trim() || licenceNumberOf(entity)
  const expiryRaw = body.licenceExpiryDate || entity.licenceExpiryDate
  const licenceExpiryDate = expiryRaw ? new Date(expiryRaw) : null
  if (status === 'APPROVED') {
    if (!licenceNumber) return badRequest('licenceNumber is required to approve')
    if (!licenceExpiryDate || Number.isNaN(licenceExpiryDate.getTime())) {
      return badRequest('licenceExpiryDate is required to approve')
    }
    if (licenceExpiryDate.getTime() <= Date.now()) {
      return badRequest('Licence expiry date is in the past; cannot approve')
    }
  }

  const updated = await db.pharmacy.update({
    where: { id },
    data: {
      verificationStatus: status,
      verifiedBy: session.userId,
      verifiedAt: status === 'APPROVED' ? new Date() : null,
      rejectionReason: status === 'REJECTED' ? reason : null,
      ...(body.licenceNumber ? { licenceNumber } : {}),
      ...(body.licenceExpiryDate ? { licenceExpiryDate } : {}),
      ...(body.licenceDocumentUrl ? { licenceDocumentUrl: body.licenceDocumentUrl } : {}),
    },
  })

  if (entity.userId) {
    await db.notification.create({
      data: {
        userId: entity.userId,
        type: 'PHARMACY_VERIFICATION',
        title: status === 'APPROVED' ? 'Pharmacy Approved' : 'Pharmacy Rejected',
        message:
          status === 'APPROVED'
            ? 'Your pharmacy verification is approved.'
            : `Your pharmacy verification was rejected: ${reason}`,
        data: JSON.stringify({ id, status }),
      },
    })
  }
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: status === 'APPROVED' ? 'PHARMACY_APPROVED' : 'PHARMACY_REJECTED',
      resourceType: 'Pharmacy',
      resourceId: id,
      metadata: JSON.stringify({ status, reason, licenceNumber, licenceExpiryDate }),
    },
  })

  return ok({ pharmacy: updated })
}
