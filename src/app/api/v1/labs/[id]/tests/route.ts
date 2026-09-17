import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/labs/[id]/tests — list tests for a lab
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const lab = await db.lab.findUnique({ where: { id } })
  if (!lab) return notFound('Lab not found')

  const url = new URL(req.url)
  const includeInactive = url.searchParams.get('includeInactive') === 'true'
  const tests = await db.labTest.findMany({
    where: includeInactive ? { labId: id } : { labId: id, active: true },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  })
  return ok({ items: tests, total: tests.length })
}

// POST /api/v1/labs/[id]/tests — add a test (admin/lab operator only)
// Body: { name, category, description?, price, fastingRequired?, reportTime?, sampleType? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN', 'LAB_OPERATOR'])
  if (!session) return badRequest('Admin or lab operator access required')

  const lab = await db.lab.findUnique({ where: { id } })
  if (!lab) return notFound('Lab not found')

  const body = await req.json().catch(() => ({} as any))
  const name = (body.name || '').toString().trim()
  const category = (body.category || 'general').toString().trim()
  const price = parseFloat(body.price)
  if (!name) return badRequest('name required')
  if (Number.isNaN(price) || price < 0) return badRequest('Valid price required')

  const test = await db.labTest.create({
    data: {
      labId: id,
      name,
      category,
      description: body.description || null,
      price,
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
      metadata: JSON.stringify({ labId: id, name, price }),
    },
  })

  return ok({ test })
}
