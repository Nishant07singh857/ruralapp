// GET /api/v1/lab/qa/orders/[id]/release-check — may this order's result
// be released right now? Lab staff (own lab) / admin only; QC state is
// internal and never shown to patients as a claim.
// Checks: daily QC gate for the order's test (qcReleaseGate), sample
// rejection state, accreditation booking state (informational here —
// in-flight reports are never blocked by accreditation expiry), and
// TAT so far. Wiring: the report upload/status routes must call the
// same pure gate before REPORT_READY (see notes.md) — this endpoint is
// the pre-flight the lab UI uses.

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { isAdminRole, isLabStaffRole } from '@/lib/lab'
import { resolveStaffLab } from '@/lib/lab-server'
import { accreditationState, computeTat, qcReleaseGate } from '@/lib/lab-qa'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'

const paramsSchema = z.object({ id: idSchema })

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function getHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['LAB_ADMIN', 'LAB_OPERATOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return fail({ code: 'FORBIDDEN', message: 'Lab staff access required' }, 403)

  const order = await dbx.labOrder.findUnique({
    where: { id },
    include: { lab: true, test: { select: { id: true, name: true } } },
  })
  if (!order) return notFound('Lab order not found')
  if (isLabStaffRole(session.role)) {
    const lab = await resolveStaffLab(session)
    if (!lab || lab.id !== order.labId) return notFound('Lab order not found')
  } else if (!isAdminRole(session.role)) {
    return fail({ code: 'FORBIDDEN', message: 'Forbidden' }, 403)
  }

  let qcLogs: any[] = []
  let qcAvailable = true
  try {
    qcLogs = await dbx.labQcLog.findMany({
      where: { labId: order.labId, testId: order.testId },
      orderBy: { recordedAt: 'desc' },
      take: 100,
    })
  } catch (err) {
    if (isSchemaPendingError(err) || typeof dbx.labQcLog?.findMany !== 'function') {
      qcAvailable = false
    } else throw err
  }

  // Fail closed: without QC storage we cannot prove QC passed.
  const qc = qcAvailable
    ? qcReleaseGate({ testId: order.testId, qcLogs })
    : { allowed: false, reason: 'QC storage is not migrated yet — result release cannot be verified', latestResult: null, dayKey: '' }

  const sampleState = order.sampleState ?? null
  const sampleBlocked = sampleState === 'REJECTED' || sampleState === 'RECOLLECTION_REQUESTED'
  const tat = computeTat({
    collectedAt: order.sampleCollectedAt,
    receivedAt: order.sampleReceivedAt ?? null,
    reportedAt: order.reportReadyAt,
    deliveredAt: order.deliveredAt,
  }, { targetHours: Number(process.env.LAB_TAT_TARGET_HOURS) || undefined })

  const reasons: string[] = []
  if (!qc.allowed && qc.reason) reasons.push(qc.reason)
  if (sampleBlocked) reasons.push('Sample was rejected and is awaiting recollection')

  return ok({
    orderId: id,
    orderCode: order.orderCode,
    status: order.status,
    test: order.test,
    releaseAllowed: reasons.length === 0,
    reasons,
    qc: { available: qcAvailable, allowed: qc.allowed, latestResult: qc.latestResult, dayKey: qc.dayKey },
    sampleState,
    accreditation: accreditationState(order.lab),
    tat,
  })
}

export const GET = withObservability({ name: 'lab.qa.release-check' }, getHandler)
