import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/labs/[id] — lab detail + tests
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const lab = await db.lab.findUnique({ where: { id } })
  if (!lab) return notFound('Lab not found')

  const tests = await db.labTest.findMany({
    where: { labId: id, active: true },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  })

  return ok({ lab, tests })
}
