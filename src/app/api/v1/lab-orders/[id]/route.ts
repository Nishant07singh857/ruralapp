import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, unauthorized, forbidden, requireRole } from '@/lib/api'
import { isAdminRole, isLabStaffRole } from '@/lib/lab'
import { labOrderDto, labOrderInclude, resolvePatientId, resolveStaffLab } from '@/lib/lab-server'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'

const getParamsSchema = z.object({ id: idSchema })

export const runtime = 'nodejs'

// GET /api/v1/lab-orders/[id] — order detail.
// Patient: own only. Lab staff (LAB_ADMIN/LAB_OPERATOR): own lab only.
// Admin: any. Non-owners get 404 (existence is not leaked).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const session = await requireRole(req, ['PATIENT', 'ADMIN', 'SUPER_ADMIN', 'LAB_ADMIN', 'LAB_OPERATOR'])
  if (!session) return unauthorized('Authentication required')

  const order = await db.labOrder.findUnique({ where: { id }, include: labOrderInclude })
  if (!order) return notFound('Lab order not found')

  if (session.role === 'PATIENT') {
    const patientId = await resolvePatientId(session)
    if (!patientId) return forbidden('Patient profile not found')
    if (patientId !== order.patientId) return notFound('Lab order not found')
    return ok({ order: labOrderDto(order as never, 'patient') })
  }
  if (isLabStaffRole(session.role)) {
    const lab = await resolveStaffLab(session)
    if (!lab || lab.id !== order.labId) return notFound('Lab order not found')
    return ok({ order: labOrderDto(order as never, 'lab') })
  }
  if (isAdminRole(session.role)) {
    return ok({ order: labOrderDto(order as never, 'admin') })
  }
  return forbidden('Access denied')
}
