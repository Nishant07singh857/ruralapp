import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, unauthorized, getSession, requireRole } from '@/lib/api'
import { isAdminRole, isLabStaffRole } from '@/lib/lab'
import { resolveStaffLab } from '@/lib/lab-server'
import { toPaise } from '@/lib/money'
import { z } from 'zod'
import { parseBody, parseParams, parseQuery, booleanSchema, idSchema, longTextSchema, numericSchema, paiseSchema, scalarSchema, shortTextSchema } from '@/lib/validation'

const postBodySchema = z.object({
  name: shortTextSchema.nullable().optional(),
  category: z.string().trim().max(100).nullable().optional(),
  pricePaise: paiseSchema.nullable().optional(),
  price: numericSchema.nullable().optional(),
  description: longTextSchema.nullable().optional(),
  fastingRequired: booleanSchema.nullable().optional(),
  reportTime: z.union([z.string().max(64), z.number()]).nullable().optional(),
  sampleType: scalarSchema.nullable().optional(),
  active: booleanSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  includeInactive: booleanSchema.optional(),
})

const getParamsSchema = z.object({
  id: idSchema,
})

const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/labs/[id]/tests — list tests for a lab
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const lab = await db.lab.findUnique({ where: { id } })
  if (!lab) return notFound('Lab not found')

  const url = new URL(req.url)
  // Inactive tests are the lab's private catalog: owning lab staff/admin only.
  let includeInactive = url.searchParams.get('includeInactive') === 'true'
  if (includeInactive) {
    const session = await getSession(req)
    const owns =
      !!session &&
      (isAdminRole(session.role) ||
        (isLabStaffRole(session.role) && (await resolveStaffLab(session))?.id === id))
    if (!owns) includeInactive = false
  }
  const tests = await db.labTest.findMany({
    where: includeInactive ? { labId: id } : { labId: id, active: true },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  })
  return ok({ items: tests, total: tests.length })
}

// POST /api/v1/labs/[id]/tests — add a test (admin/lab operator only)
// Body: { name, category, description?, pricePaise, fastingRequired?,
//         reportTime?, sampleType? } — money is paise; legacy price is rupees.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN', 'LAB_ADMIN', 'LAB_OPERATOR'])
  if (!session) return unauthorized('Admin or lab access required')

  const lab = await db.lab.findUnique({ where: { id } })
  if (!lab) return notFound('Lab not found')
  if (isLabStaffRole(session.role) && (await resolveStaffLab(session))?.id !== id) {
    return notFound('Lab not found')
  }

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const name = (body.name || '').toString().trim()
  const category = (body.category || 'general').toString().trim()
  const pricePaise: bigint | null =
    body.pricePaise != null
      ? Number.isSafeInteger(body.pricePaise) && body.pricePaise >= 0
        ? BigInt(body.pricePaise)
        : null
      : body.price != null && Number.isFinite(Number(body.price)) && Number(body.price) >= 0
        ? toPaise(Number(body.price))
        : null
  if (!name) return badRequest('name required')
  if (pricePaise == null) return badRequest('Valid pricePaise required')

  const test = await db.labTest.create({
    data: {
      labId: id,
      name,
      category,
      description: body.description || null,
      price: pricePaise,
      fastingRequired: !!body.fastingRequired,
      reportTime: body.reportTime || null,
      sampleType: body.sampleType || null,
      active: body.active !== false,
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'LAB_TEST_CREATED',
      resourceType: 'LabTest',
      resourceId: test.id,
      metadata: JSON.stringify({ labId: id, name, pricePaise: Number(pricePaise) }),
    },
  })

  return ok({ test })
}
