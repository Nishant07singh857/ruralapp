// /api/v1/lab/qa/qc-logs — daily QC logs per test/analyser.
// POST: lab staff record QC for a test belonging to their own lab.
//   Body: { testId, analyserId?, result: PASS|FAIL, qcLevel?,
//           correctiveAction?, recordedAt? }
//   A FAIL without corrective action is accepted (action may follow);
//   the release gate (qcReleaseGate) blocks result release until a
//   documented recovery PASS exists the same IST day.
// GET: own lab's logs (admin: ?labId=), filter ?testId=&day=yyyy-mm-dd (IST).
// Schema additions: ruralapp-180d-parts/B/schema-proposal.txt.

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { isLabStaffRole, isAdminRole } from '@/lib/lab'
import { resolveStaffLab } from '@/lib/lab-server'
import { QC_RESULTS, istDayKey, qcLogBlockReason } from '@/lib/lab-qa'
import { z } from 'zod'
import { parseBody, parseQuery, idSchema, queryIntSchema, shortTextSchema, longTextSchema } from '@/lib/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const postBodySchema = z.object({
  testId: idSchema,
  analyserId: shortTextSchema.nullable().optional(),
  result: z.enum(QC_RESULTS),
  qcLevel: shortTextSchema.nullable().optional(),
  correctiveAction: longTextSchema.nullable().optional(),
  recordedAt: z.string().max(64).nullable().optional(),
})

async function postHandler(req: NextRequest) {
  const session = await requireRole(req, ['LAB_ADMIN', 'LAB_OPERATOR'])
  if (!session) return fail({ code: 'FORBIDDEN', message: 'Lab staff access required' }, 403)
  if (typeof dbx.labQcLog?.create !== 'function') {
    return fail({ code: 'SCHEMA_PENDING', message: 'Lab QC storage is not migrated yet' }, 503)
  }
  const lab = await resolveStaffLab(session)
  if (!lab) return fail({ code: 'FORBIDDEN', message: 'Lab profile not found' }, 403)

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data
  const block = qcLogBlockReason({ ...body, recordedAt: body.recordedAt ?? null })
  if (block) return badRequest(block)

  const test = await db.labTest.findUnique({ where: { id: body.testId }, select: { id: true, labId: true, name: true } })
  if (!test || test.labId !== lab.id) return badRequest('Lab test not found for your lab')

  const recordedAt = body.recordedAt ? new Date(body.recordedAt) : new Date()
  if (Number.isNaN(recordedAt.getTime())) return badRequest('recordedAt is not a valid time')
  if (recordedAt.getTime() > Date.now() + 5 * 60 * 1000) return badRequest('recordedAt is in the future')

  let log
  try {
    log = await dbx.labQcLog.create({
      data: {
        labId: lab.id,
        testId: body.testId,
        analyserId: body.analyserId?.trim() || null,
        result: body.result,
        qcLevel: body.qcLevel?.trim() || null,
        correctiveAction: body.correctiveAction?.trim() || null,
        recordedBy: session.userId,
        recordedAt,
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Lab QC storage is not migrated yet' }, 503)
    }
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: body.result === 'FAIL' ? 'LAB_QC_FAIL' : 'LAB_QC_PASS',
      resourceType: 'LabTest', resourceId: body.testId,
      metadata: JSON.stringify({
        labId: lab.id, testName: test.name, analyserId: log.analyserId,
        qcLevel: log.qcLevel, hasCorrectiveAction: !!log.correctiveAction,
        dayKey: istDayKey(recordedAt),
      }),
    },
  }).catch(() => undefined)

  return ok({ log: qcLogDto(log) }, 201)
}

function qcLogDto(l: any) {
  return {
    id: l.id, labId: l.labId, testId: l.testId, analyserId: l.analyserId,
    result: l.result, qcLevel: l.qcLevel, correctiveAction: l.correctiveAction,
    recordedBy: l.recordedBy, recordedAt: l.recordedAt, dayKey: istDayKey(l.recordedAt),
  }
}

const getQuerySchema = z.object({
  labId: idSchema.optional(),
  testId: idSchema.optional(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  limit: queryIntSchema(1, 200).optional(),
})

async function getHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await requireRole(req, ['LAB_ADMIN', 'LAB_OPERATOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  let labId = parsedQuery.data.labId ?? null
  if (isLabStaffRole(session.role)) {
    const lab = await resolveStaffLab(session)
    if (!lab) return fail({ code: 'FORBIDDEN', message: 'Lab profile not found' }, 403)
    labId = lab.id
  } else if (!isAdminRole(session.role)) {
    return fail({ code: 'FORBIDDEN', message: 'Forbidden' }, 403)
  }

  let logs: any[]
  try {
    logs = await dbx.labQcLog.findMany({
      where: {
        ...(labId ? { labId } : {}),
        ...(parsedQuery.data.testId ? { testId: parsedQuery.data.testId } : {}),
      },
      orderBy: { recordedAt: 'desc' },
      take: 500,
    })
  } catch (err) {
    if (isSchemaPendingError(err) || typeof dbx.labQcLog?.findMany !== 'function') {
      return fail({ code: 'SCHEMA_PENDING', message: 'Lab QC storage is not migrated yet' }, 503)
    }
    throw err
  }
  const day = parsedQuery.data.day
  const filtered = (day ? logs.filter((l: any) => istDayKey(l.recordedAt) === day) : logs)
    .slice(0, parsedQuery.data.limit ?? 100)

  return ok({ items: filtered.map(qcLogDto) })
}

export const POST = withObservability({ name: 'lab.qa.qc-logs.post' }, postHandler)
export const GET = withObservability({ name: 'lab.qa.qc-logs.get' }, getHandler)
