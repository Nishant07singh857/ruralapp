import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { z } from 'zod'
import { parseBody, parseQuery, intSchema, numericSchema, pincodeSchema, scalarSchema, shortTextSchema, documentUrlSchema } from '@/lib/validation'
import { nablBadge, nablSubmissionBlockReason } from '@/lib/lab'

const postBodySchema = z.object({
  name: shortTextSchema.nullable().optional(),
  address: z.string().max(10000).nullable().optional(),
  latitude: numericSchema.nullable().optional(),
  longitude: numericSchema.nullable().optional(),
  ownerName: shortTextSchema.nullable().optional(),
  pincode: z.union([z.literal(''), pincodeSchema]).nullable().optional(),
  city: shortTextSchema.nullable().optional(),
  state: shortTextSchema.nullable().optional(),
  licenseNumber: shortTextSchema.nullable().optional(),
  licenceNumber: shortTextSchema.nullable().optional(),
  licenceDocumentUrl: documentUrlSchema.nullable().optional(),
  licenceExpiryDate: z.union([z.string().max(64), z.number()]).nullable().optional(),
  operatingHours: z.string().max(500).nullable().optional(),
  serviceRadiusKm: intSchema.nullable().optional(),
  homeCollection: scalarSchema.nullable().optional(),
  rating: numericSchema.nullable().optional(),
  nablNumber: shortTextSchema.nullable().optional(),
  nablValidUntil: z.union([z.string().max(64), z.number()]).nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  status: z.string().trim().max(100).optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/admin/labs — list all labs (including pending/rejected) for admin
export async function GET(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const url = new URL(req.url)
  const status = url.searchParams.get('status')
  const where: any = {}
  if (status) where.verificationStatus = status

  const labs = await db.lab.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { tests: true, orders: true } } },
    take: 200,
  })
  return ok({
    items: labs.map((l) => ({ ...l, nabl: nablBadge(l as never) })),
    total: labs.length,
  })
}

// POST /api/v1/admin/labs — create a new lab
// Body: { name, ownerName?, address, pincode?, city?, state?, latitude?, longitude?, licenseNumber?, operatingHours?, serviceRadiusKm?, homeCollection?, rating? }
export async function POST(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const name = (body.name || '').toString().trim()
  const address = (body.address || '').toString().trim()
  if (!name) return badRequest('name required')
  if (!address) return badRequest('address required')
  const nablBlock = nablSubmissionBlockReason({
    nablNumber: body.nablNumber,
    nablValidUntil: body.nablValidUntil,
  })
  if (nablBlock) return badRequest(nablBlock)

  const lat = body.latitude != null ? parseFloat(body.latitude) : null
  const lng = body.longitude != null ? parseFloat(body.longitude) : null
  const lab = await db.lab.create({
    data: {
      name,
      ownerName: body.ownerName || null,
      address,
      pincode: body.pincode || null,
      city: body.city || null,
      state: body.state || null,
      latitude: lat != null && !Number.isNaN(lat) ? lat : null,
      longitude: lng != null && !Number.isNaN(lng) ? lng : null,
      licenseNumber: body.licenseNumber || body.licenceNumber || null,
      licenceNumber: body.licenceNumber || body.licenseNumber || null,
      licenceDocumentUrl: body.licenceDocumentUrl || null,
      licenceExpiryDate: body.licenceExpiryDate ? new Date(body.licenceExpiryDate) : null,
      operatingHours: body.operatingHours || null,
      serviceRadiusKm: parseInt(body.serviceRadiusKm || '15') || 15,
      homeCollection: body.homeCollection !== false,
      rating: parseFloat(body.rating || '0') || 0,
      // Approval only via /admin/labs/[id]/verify (licence-checked).
      verificationStatus: 'PENDING',
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'LAB_CREATED',
      resourceType: 'Lab',
      resourceId: lab.id,
      metadata: JSON.stringify({
        name,
        address,
        // NABL columns pending schema (E-lab.md); claim kept in audit trail.
        nablNumber: (body.nablNumber || '').toString().trim() || null,
        nablValidUntil: body.nablValidUntil || null,
      }),
    },
  })

  const nablNumber = (body.nablNumber || '').toString().trim() || null
  return ok({
    lab: { ...lab, nabl: nablBadge(lab as never) },
    ...(nablNumber
      ? { nablSaved: false, nablNote: 'NABL claim recorded in audit log; accreditation columns pending schema migration' }
      : {}),
  })
}
