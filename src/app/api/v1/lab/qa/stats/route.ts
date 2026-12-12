// GET /api/v1/lab/qa/stats — lab QA dashboard stats for the caller's lab
// (admin: ?labId= required). Query: ?days=30 (1..90).
// TAT (collected -> received -> reported) median/p90/within-target and
// breach counts from LabOrder timestamps; today's QC pass/fail summary;
// sample-rejection count in window; accreditation state. QC/rejection
// sections report available:false pre-migration instead of fake zeros.

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { isAdminRole, isLabStaffRole } from '@/lib/lab'
import { resolveStaffLab } from '@/lib/lab-server'
import { accreditationState, istDayKey, tatStats } from '@/lib/lab-qa'
import { z } from 'zod'
import { parseQuery, idSchema, queryIntSchema } from '@/lib/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const getQuerySchema = z.object({
  labId: idSchema.optional(),
  days: queryIntSchema(1, 90).optional(),
})

async function getHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await requireRole(req, ['LAB_ADMIN', 'LAB_OPERATOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  let lab: any = null
  if (isLabStaffRole(session.role)) {
    lab = await resolveStaffLab(session)
    if (!lab) return fail({ code: 'FORBIDDEN', message: 'Lab profile not found' }, 403)
  } else if (isAdminRole(session.role)) {
    if (!parsedQuery.data.labId) return badRequest('labId is required for admin stats')
    lab = await db.lab.findUnique({ where: { id: parsedQuery.data.labId } })
    if (!lab) return badRequest('Lab not found')
  }

  const days = parsedQuery.data.days ?? 30
  const since = new Date(Date.now() - days * 86400_000)
  const targetHours = Number(process.env.LAB_TAT_TARGET_HOURS) || undefined

  const orders: any[] = await dbx.labOrder.findMany({
    where: { labId: lab.id, createdAt: { gte: since }, status: { not: 'CANCELLED' } },
    orderBy: { createdAt: 'desc' },
    take: 2000,
  })
  const tat = tatStats(
    orders.map((o: any) => ({
      collectedAt: o.sampleCollectedAt,
      receivedAt: o.sampleReceivedAt ?? null,
      reportedAt: o.reportReadyAt,
      deliveredAt: o.deliveredAt,
    })),
    { targetHours },
  )
  const byStatus: Record<string, number> = {}
  for (const o of orders) byStatus[o.status] = (byStatus[o.status] || 0) + 1

  let qc: { available: boolean; todayPass: number; todayFail: number; testsWithQcToday: number } =
    { available: false, todayPass: 0, todayFail: 0, testsWithQcToday: 0 }
  try {
    const logs: any[] = await dbx.labQcLog.findMany({
      where: { labId: lab.id, recordedAt: { gte: new Date(Date.now() - 2 * 86400_000) } },
      take: 1000,
    })
    const today = istDayKey(new Date())
    const todays = logs.filter((l: any) => istDayKey(l.recordedAt) === today)
    qc = {
      available: true,
      todayPass: todays.filter((l: any) => l.result === 'PASS').length,
      todayFail: todays.filter((l: any) => l.result === 'FAIL').length,
      testsWithQcToday: new Set(todays.map((l: any) => l.testId)).size,
    }
  } catch (err) {
    if (!isSchemaPendingError(err) && typeof dbx.labQcLog?.findMany === 'function') throw err
  }

  let rejections: { available: boolean; count: number; byReason: Record<string, number> } =
    { available: false, count: 0, byReason: {} }
  try {
    const rows: any[] = await dbx.labSampleRejection.findMany({
      where: { labId: lab.id, rejectedAt: { gte: since } },
      take: 1000,
    })
    const byReason: Record<string, number> = {}
    for (const r of rows) byReason[r.reason] = (byReason[r.reason] || 0) + 1
    rejections = { available: true, count: rows.length, byReason }
  } catch (err) {
    if (!isSchemaPendingError(err) && typeof dbx.labSampleRejection?.findMany === 'function') throw err
  }

  return ok({
    labId: lab.id,
    windowDays: days,
    tatTargetHours: targetHours ?? 24,
    ordersInWindow: orders.length,
    byStatus,
    tat,
    qc,
    rejections,
    accreditation: accreditationState(lab),
  })
}

export const GET = withObservability({ name: 'lab.qa.stats' }, getHandler)
