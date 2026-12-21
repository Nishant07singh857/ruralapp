import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, roleGate } from '@/lib/api'
import { evaluateLicenceApproval, mergeLicenceEvidence } from '@/lib/registration-verify'
import { z } from 'zod'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { parseBody, parseParams, idSchema, longTextSchema, shortTextSchema, documentUrlSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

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
// APPROVED requires a licence number, a future licence expiry date AND
// a licence document (from the body or already on record, via
// evaluateLicenceApproval) — approving without them would
// let an unlicensed pharmacy trade. REJECTED requires a reason.
// Records verifiedBy/verifiedAt/rejectionReason and audits the decision.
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

  const entity = await db.pharmacy.findUnique({ where: { id } })
  if (!entity) return notFound('Pharmacy not found')

  // Licence gate: number + FUTURE expiry + document, merged from the
  // stored record and admin-supplied body evidence (admin wins).
  let licenceNumber: string | null = null
  let licenceExpiryDate: Date | null = null
  let licenceDocumentUrl: string | null = null
  if (status === 'APPROVED') {
    const licence = evaluateLicenceApproval(mergeLicenceEvidence(entity as never, body))
    if (!licence.ok) return badRequest(licence.message, licence.code)
    licenceNumber = licence.licenceNumber
    licenceExpiryDate = licence.licenceExpiryDate
    licenceDocumentUrl = licence.licenceDocumentUrl
  }

  const updated = await db.pharmacy.update({
    where: { id },
    data: {
      verificationStatus: status,
      verifiedBy: session.userId,
      verifiedAt: status === 'APPROVED' ? new Date() : null,
      rejectionReason: status === 'REJECTED' ? reason : null,
      ...(status === 'APPROVED'
        ? { licenceNumber, drugLicenseNumber: licenceNumber, licenceExpiryDate, licenceDocumentUrl }
        : {
            ...(body.licenceNumber ? { licenceNumber: body.licenceNumber } : {}),
            ...(body.licenceExpiryDate ? { licenceExpiryDate: new Date(body.licenceExpiryDate) } : {}),
            ...(body.licenceDocumentUrl ? { licenceDocumentUrl: body.licenceDocumentUrl } : {}),
          }),
    },
  })

  // Login follows the decision: APPROVED activates the partner account
  // (registration creates it active=false), REJECTED keeps/puts it off.
  if (entity.userId) {
    await db.user.update({ where: { id: entity.userId }, data: { active: status === 'APPROVED' } })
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

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
