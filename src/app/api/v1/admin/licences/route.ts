import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, roleGate } from '@/lib/api'
import { licenceNumberOf } from '@/lib/licence'
import { evaluateLicenceApproval, mergeLicenceEvidence } from '@/lib/registration-verify'
import { z } from 'zod'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { parseBody, parseQuery, idSchema, longTextSchema, scalarSchema, shortTextSchema, documentUrlSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const patchBodySchema = z.object({
  entityType: z.string().trim().max(100).nullable().optional(),
  entityId: z.union([z.literal(''), idSchema]).nullable().optional(),
  action: scalarSchema.nullable().optional(),
  reason: longTextSchema.nullable().optional(),
  notes: longTextSchema.nullable().optional(),
  // Admin may supply/complete licence evidence at approval time;
  // approval still requires number + future expiry + document.
  licenceNumber: shortTextSchema.nullable().optional(),
  licenceExpiryDate: z.union([z.string().max(64), z.number()]).nullable().optional(),
  licenceDocumentUrl: documentUrlSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  status: z.string().trim().max(100).optional(),
})


export const runtime = 'nodejs'

// Admin licence verification queue across Pharmacy / Doctor / Lab.
//   GET   /api/v1/admin/licences?status=PENDING
//         -> { items: [{ entityType, entityId, name, licenceNumber,
//                         licenceDocumentUrl, licenceExpiryDate,
//                         verificationStatus, rejectionReason }] }
//   PATCH /api/v1/admin/licences
//         { entityType: 'pharmacy'|'doctor'|'lab', entityId,
//           action: 'approve'|'reject', reason? }
// PATCH applies exactly the same rules as the per-entity verify routes
// (admin/pharmacies|doctors|labs/[id]/verify): approve requires a licence
// number, a future licence expiry date AND a licence document (on record
// or supplied in the body, via evaluateLicenceApproval), reject requires a
// reason; verifiedBy/verifiedAt/rejectionReason are recorded, the owner is
// notified and the decision is audited.

const ENTITY_TYPES = ['pharmacy', 'doctor', 'lab'] as const
type EntityType = (typeof ENTITY_TYPES)[number]

const LABEL: Record<EntityType, string> = {
  pharmacy: 'Pharmacy',
  doctor: 'Doctor',
  lab: 'Lab',
}

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED']

function queueItem(entityType: EntityType, row: any, name: string | null) {
  return {
    entityType,
    entityId: row.id,
    name,
    licenceNumber: licenceNumberOf(row),
    licenceDocumentUrl: row.licenceDocumentUrl ?? null,
    licenceExpiryDate: row.licenceExpiryDate ?? null,
    verificationStatus: row.verificationStatus,
    rejectionReason: row.rejectionReason ?? null,
  }
}

async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const status = (req.nextUrl.searchParams.get('status') || 'PENDING').toUpperCase()
  if (!STATUSES.includes(status)) {
    return badRequest(`status must be one of ${STATUSES.join(', ')}`)
  }

  const select = {
    id: true,
    licenceNumber: true,
    licenceDocumentUrl: true,
    licenceExpiryDate: true,
    verificationStatus: true,
    rejectionReason: true,
    createdAt: true,
  } as const

  const [pharmacies, doctors, labs] = await Promise.all([
    db.pharmacy.findMany({
      where: { verificationStatus: status },
      select: { ...select, name: true, drugLicenseNumber: true },
      orderBy: { createdAt: 'asc' },
    }),
    db.doctor.findMany({
      where: { verificationStatus: status },
      select: { ...select, registrationNumber: true, user: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    db.lab.findMany({
      where: { verificationStatus: status },
      select: { ...select, name: true, licenseNumber: true },
      orderBy: { createdAt: 'asc' },
    }),
  ])

  const items = [
    ...pharmacies.map((r: any) => queueItem('pharmacy', r, r.name)),
    ...doctors.map((r: any) => queueItem('doctor', r, r.user?.name ?? null)),
    ...labs.map((r: any) => queueItem('lab', r, r.name)),
  ]

  return ok({ items })
}

async function findEntity(entityType: EntityType, entityId: string): Promise<any | null> {
  if (entityType === 'pharmacy') return db.pharmacy.findUnique({ where: { id: entityId } })
  if (entityType === 'doctor') return db.doctor.findUnique({ where: { id: entityId } })
  return db.lab.findUnique({ where: { id: entityId } })
}

async function updateEntity(entityType: EntityType, entityId: string, data: any): Promise<any> {
  if (entityType === 'pharmacy') return db.pharmacy.update({ where: { id: entityId }, data })
  if (entityType === 'doctor') return db.doctor.update({ where: { id: entityId }, data })
  return db.lab.update({ where: { id: entityId }, data })
}

async function PATCHHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'changing a licence decision')
  if (mfaGate) return mfaGate

  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const entityType = (body.entityType || '').toString().toLowerCase() as EntityType
  if (!ENTITY_TYPES.includes(entityType)) {
    return badRequest("entityType must be 'pharmacy', 'doctor' or 'lab'")
  }
  const entityId = (body.entityId || '').toString().trim()
  if (!entityId) return badRequest('entityId is required')
  const action = (body.action || '').toString().toLowerCase()
  if (!['approve', 'reject'].includes(action)) {
    return badRequest("action must be 'approve' or 'reject'")
  }
  const status = action === 'approve' ? 'APPROVED' : 'REJECTED'
  const reason = (body.reason || body.notes || '').toString().trim() || null
  if (status === 'REJECTED' && !reason) return badRequest('reason is required to reject')

  const label = LABEL[entityType]
  const entity = await findEntity(entityType, entityId)
  if (!entity) return notFound(`${label} not found`)

  let licenceNumber: string | null = licenceNumberOf(entity)
  let licenceExpiryDate: Date | null = entity.licenceExpiryDate ? new Date(entity.licenceExpiryDate) : null
  let licenceDocumentUrl: string | null = entity.licenceDocumentUrl ?? null
  if (status === 'APPROVED') {
    const licence = evaluateLicenceApproval(mergeLicenceEvidence(entity as never, body))
    if (!licence.ok) return badRequest(licence.message, licence.code)
    licenceNumber = licence.licenceNumber
    licenceExpiryDate = licence.licenceExpiryDate
    licenceDocumentUrl = licence.licenceDocumentUrl
  }

  const legacyLicenceField =
    entityType === 'pharmacy' ? 'drugLicenseNumber' : entityType === 'doctor' ? 'registrationNumber' : 'licenseNumber'
  const updated = await updateEntity(entityType, entityId, {
    verificationStatus: status,
    verifiedBy: session.userId,
    verifiedAt: status === 'APPROVED' ? new Date() : null,
    rejectionReason: status === 'REJECTED' ? reason : null,
    ...(status === 'APPROVED'
      ? { licenceNumber, [legacyLicenceField]: licenceNumber, licenceExpiryDate, licenceDocumentUrl }
      : {}),
  })

  if (entity.userId) {
    await db.notification.create({
      data: {
        userId: entity.userId,
        type: `${label.toUpperCase()}_VERIFICATION`,
        title: status === 'APPROVED' ? `${label} Approved` : `${label} Rejected`,
        message:
          status === 'APPROVED'
            ? `Your ${label.toLowerCase()} verification is approved.`
            : `Your ${label.toLowerCase()} verification was rejected: ${reason}`,
        data: JSON.stringify({ id: entityId, status }),
      },
    })
  }
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: `${label.toUpperCase()}_${status}`,
      resourceType: label,
      resourceId: entityId,
      metadata: JSON.stringify({ status, reason, licenceNumber, licenceExpiryDate }),
    },
  })

  const name =
    entityType === 'doctor'
      ? (await db.user.findUnique({ where: { id: entity.userId }, select: { name: true } }))?.name ?? null
      : updated.name ?? null

  return ok({ item: queueItem(entityType, updated, name) })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
