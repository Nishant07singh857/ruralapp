import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'

export const runtime = 'nodejs'

// GET /api/v1/medicine-requests/[id] — detail with responses
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const request = await db.medicineRequest.findUnique({
    where: { id },
    include: {
      patient: { include: { user: true } },
      responses: { include: { pharmacy: true }, orderBy: { createdAt: 'asc' } },
    },
  })
  if (!request) return notFound('Medicine request not found')
  return ok({ request })
}
