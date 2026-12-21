import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, fail, getSession, type MockSession } from '@/lib/api'
import { licenceNumberOf } from '@/lib/licence'
import { z } from 'zod'
import { parseBody, parseQuery, shortTextSchema, documentUrlSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const patchBodySchema = z.object({
  entityType: z.string().trim().max(100).nullable().optional(),
  licenceNumber: shortTextSchema.nullable().optional(),
  licenceDocumentUrl: documentUrlSchema.nullable().optional(),
  licenceExpiryDate: z.union([z.string().max(64), z.number()]).nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  entityType: z.string().trim().max(100).optional(),
})


export const runtime = 'nodejs'

// Own-entity licence details for pharmacy / doctor / lab profiles.
//   GET   /api/v1/licences/me?entityType=pharmacy|doctor|lab
//         -> { licence: { entityType, entityId, name, licenceNumber,
//                         licenceDocumentUrl, licenceExpiryDate,
//                         verificationStatus, rejectionReason, verifiedAt } }
//   PATCH /api/v1/licences/me
//         { entityType, licenceNumber, licenceDocumentUrl, licenceExpiryDate }
//
// The entity is resolved ONLY from the verified session (userId, doctor-owned
// pharmacy/lab, or the server-issued pharmacyId/labId claim) — a client-sent
// entity id is never accepted. Submitting a new/changed licence resets
// verificationStatus to PENDING and clears verifiedBy/verifiedAt/
// rejectionReason so an admin must re-verify it; resubmitting identical
// details leaves the current status untouched. Every submission is audited.

const ENTITY_TYPES = ['pharmacy', 'doctor', 'lab'] as const
type EntityType = (typeof ENTITY_TYPES)[number]

const LABEL: Record<EntityType, string> = {
  pharmacy: 'Pharmacy',
  doctor: 'Doctor',
  lab: 'Lab',
}

function parseEntityType(raw: unknown): EntityType | null {
  const value = (raw || '').toString().toLowerCase() as EntityType
  return ENTITY_TYPES.includes(value) ? value : null
}

/** Resolve the caller's own entity; null when they have no such profile. */
async function resolveOwnEntity(
  session: MockSession,
  entityType: EntityType,
): Promise<any | null> {
  if (entityType === 'doctor') {
    // Doctor claim must belong to the session user (same check as doctor/labs).
    if (session.doctorId) {
      const byClaim = await db.doctor.findFirst({
        where: { id: session.doctorId, userId: session.userId },
        include: { user: { select: { name: true } } },
      })
      if (byClaim) return byClaim
    }
    return db.doctor.findUnique({
      where: { userId: session.userId },
      include: { user: { select: { name: true } } },
    })
  }

  if (entityType === 'pharmacy') {
    const own = await db.pharmacy.findFirst({
      where: {
        OR: [{ userId: session.userId }, { ownerDoctor: { userId: session.userId } }],
      },
    })
    if (own) return own
    // Pharmacy member (pharmacist): session claim, re-checked against
    // membership so a removed member loses access immediately.
    if (session.pharmacyId) {
      const member = await db.pharmacyMember.findUnique({
        where: {
          pharmacyId_userId: { pharmacyId: session.pharmacyId, userId: session.userId },
        },
        select: { id: true },
      })
      if (member) return db.pharmacy.findUnique({ where: { id: session.pharmacyId } })
    }
    return null
  }

  const own = await db.lab.findFirst({
    where: {
      OR: [{ userId: session.userId }, { ownerDoctor: { userId: session.userId } }],
    },
  })
  if (own) return own
  // Lab operator: server-issued labId claim (same pattern as lab-orders).
  if (session.labId) return db.lab.findUnique({ where: { id: session.labId } })
  return null
}

function licenceView(entityType: EntityType, entity: any) {
  return {
    entityType,
    entityId: entity.id,
    name: entityType === 'doctor' ? entity.user?.name ?? null : entity.name ?? null,
    licenceNumber: licenceNumberOf(entity),
    licenceDocumentUrl: entity.licenceDocumentUrl ?? null,
    licenceExpiryDate: entity.licenceExpiryDate ?? null,
    verificationStatus: entity.verificationStatus,
    rejectionReason: entity.rejectionReason ?? null,
    verifiedAt: entity.verifiedAt ?? null,
  }
}

async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  const entityType = parseEntityType(req.nextUrl.searchParams.get('entityType'))
  if (!entityType) return badRequest("entityType must be 'pharmacy', 'doctor' or 'lab'")

  const entity = await resolveOwnEntity(session, entityType)
  if (!entity) return notFound(`${LABEL[entityType]} profile not found for this account`)

  return ok({ licence: licenceView(entityType, entity) })
}

async function PATCHHandler(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const entityType = parseEntityType(body.entityType)
  if (!entityType) return badRequest("entityType must be 'pharmacy', 'doctor' or 'lab'")

  const licenceNumber = (body.licenceNumber || '').toString().trim()
  if (!licenceNumber) return badRequest('licenceNumber is required')

  const licenceDocumentUrl =
    body.licenceDocumentUrl == null || body.licenceDocumentUrl === ''
      ? null
      : body.licenceDocumentUrl.toString().trim()
  if (licenceDocumentUrl && !/^https?:\/\//i.test(licenceDocumentUrl)) {
    return badRequest('licenceDocumentUrl must be an http(s) URL')
  }

  let licenceExpiryDate: Date | null = null
  if (body.licenceExpiryDate) {
    licenceExpiryDate = new Date(body.licenceExpiryDate)
    if (Number.isNaN(licenceExpiryDate.getTime())) {
      return badRequest('licenceExpiryDate must be a valid date')
    }
  }

  const entity = await resolveOwnEntity(session, entityType)
  if (!entity) return notFound(`${LABEL[entityType]} profile not found for this account`)

  const changed =
    licenceNumberOf(entity) !== licenceNumber ||
    (entity.licenceDocumentUrl ?? null) !== licenceDocumentUrl ||
    (entity.licenceExpiryDate ? new Date(entity.licenceExpiryDate).getTime() : null) !==
      (licenceExpiryDate ? licenceExpiryDate.getTime() : null)

  const data: any = { licenceNumber, licenceDocumentUrl, licenceExpiryDate }
  if (changed) {
    // New/changed licence must be re-verified by an admin before trading.
    data.verificationStatus = 'PENDING'
    data.verifiedBy = null
    data.verifiedAt = null
    data.rejectionReason = null
  }

  const updated =
    entityType === 'pharmacy'
      ? await db.pharmacy.update({ where: { id: entity.id }, data })
      : entityType === 'doctor'
        ? await db.doctor.update({
            where: { id: entity.id },
            data,
            include: { user: { select: { name: true } } },
          })
        : await db.lab.update({ where: { id: entity.id }, data })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'LICENCE_UPDATED',
      resourceType: LABEL[entityType],
      resourceId: entity.id,
      metadata: JSON.stringify({
        licenceNumber,
        licenceDocumentUrl,
        licenceExpiryDate,
        changed,
        previousStatus: entity.verificationStatus,
        verificationStatus: updated.verificationStatus,
      }),
    },
  })

  return ok({ licence: licenceView(entityType, updated) })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
