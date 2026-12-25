// /api/v1/lab/qa/orders/[id]/amendments — report amendment/versioning.
// POST (multipart: file, reason, note?): lab staff (own lab) upload an
//   amended report. The new version supersedes the current one; the
//   original file + version row are RETAINED (never overwritten/deleted).
//   Allowed after DELIVERED — correcting a delivered result is the point.
//   Patient is notified (order code only, no PHI); SMS hook is
//   fail-closed on MSG91_TEMPLATE_LAB_REPORT_AMENDED like lab-server.
//   First amendment backfills a v1 row from the existing stored report.
// GET: version history (owning patient / own lab / admin). Storage keys
//   never leave the server; patients download the current version via
//   GET /lab-orders/[id]/report.
// Schema additions: ruralapp-180d-parts/B/schema-proposal.txt.

import { NextRequest } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, getSession, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { putPrivateObject, StorageNotConfigured } from '@/lib/storage'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import {
  LAB_REPORT_BUCKET,
  LAB_REPORT_MAX_BYTES,
  hasPrivateReport,
  isAdminRole,
  isLabStaffRole,
  labReportObjectKey,
  makeReportRef,
  parseReportRef,
} from '@/lib/lab'
import { validateAndSanitiseUpload } from '@/lib/upload-validation'
import { resolvePatientId, resolveStaffLab } from '@/lib/lab-server'
import { relay, channels, events } from '@/lib/realtime'
import {
  qcReleaseGate,
  REPORT_AMENDMENT_REASONS,
  currentReportVersion,
  nextReportVersion,
  reportAmendmentBlockReason,
  reportAmendmentNotification,
  reportVersionHistoryDto,
} from '@/lib/lab-qa'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { log } from '@/lib/logger'

const paramsSchema = z.object({ id: idSchema })

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function loadOrder(id: string) {
  return dbx.labOrder.findUnique({
    where: { id },
    include: {
      test: { select: { id: true, name: true } },
      patient: {
        select: { id: true, userId: true, user: { select: { phone: true } } },
      },
    },
  })
}

function existingStorageKey(order: any): string | null {
  if (order.reportStorageKey) return order.reportStorageKey
  const ref = parseReportRef(order.reportUrl)
  return ref.kind === 'private' ? ref.key : null
}

async function postHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['LAB_ADMIN', 'LAB_OPERATOR'])
  if (!gate.session) return gate.response
  const session = gate.session
  if (typeof dbx.labReportVersion?.create !== 'function') {
    return fail({ code: 'SCHEMA_PENDING', message: 'Report-version storage is not migrated yet' }, 503)
  }
  const lab = await resolveStaffLab(session)
  if (!lab) return fail({ code: 'FORBIDDEN', message: 'Lab profile not found' }, 403)

  const order = await loadOrder(id)
  if (!order || order.labId !== lab.id) return notFound('Lab order not found')

  const form = await req.formData().catch(() => null)
  if (!form) return badRequest('Multipart form data required')
  const reason = String(form.get('reason') || '').toUpperCase()
  const note = String(form.get('note') || '').trim() || null
  if (!(REPORT_AMENDMENT_REASONS as readonly string[]).includes(reason)) {
    return badRequest(`reason must be one of: ${REPORT_AMENDMENT_REASONS.join(', ')}`)
  }

  const hasReport = hasPrivateReport(order.reportUrl) || !!order.reportStorageKey
  const block = reportAmendmentBlockReason({ orderStatus: order.status, hasReport, reason, note })
  if (block) return badRequest(block, 'REPORT_AMENDMENT')

  // QA gate (item 27): an amended report supersedes the released one,
  // so it must pass the same daily-QC gate as a first upload/re-upload
  // (lab-orders/[id]/report). Amendment is not a QC bypass.
  if (process.env.LAB_QC_REQUIRED !== 'false') {
    let qcLogs: any[] = []
    try {
      qcLogs = await (db as any).labQcLog.findMany({
        where: { labId: order.labId, testId: order.testId, recordedAt: { gte: new Date(Date.now() - 36 * 3600 * 1000) } },
        orderBy: { recordedAt: 'asc' },
      })
    } catch { qcLogs = [] }
    const gate = qcReleaseGate({ testId: order.testId, qcLogs })
    if (!gate.allowed) return badRequest(gate.reason || 'QC gate blocked report amendment', 'QC_GATE')
  }

  const file = form.get('file')
  if (!(file instanceof File)) return badRequest('Amended report file (`file`) is required')
  if (file.size > LAB_REPORT_MAX_BYTES) return badRequest('Report file too large (max 10MB)')
  // Shared validator (audit item 19): magic-byte + sharp/EXIF for images.
  const validated = await validateAndSanitiseUpload({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name,
    declaredContentType: file.type,
    maxBytes: LAB_REPORT_MAX_BYTES,
  })
  if (!validated.ok) return badRequest('Report must be a PDF, PNG, JPEG or WebP file')
  const sniffed = validated.upload
  const bytes = sniffed.body

  let versions: any[]
  try {
    versions = await dbx.labReportVersion.findMany({
      where: { labOrderId: id },
      orderBy: { version: 'asc' },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Report-version storage is not migrated yet' }, 503)
    }
    throw err
  }

  // Backfill v1 from the existing report so the original is retained in
  // history before it is superseded.
  if (versions.length === 0) {
    const key = existingStorageKey(order)
    if (!key) return badRequest('Existing report is not privately stored — re-upload it before amending')
    const v1 = await dbx.labReportVersion.create({
      data: {
        labOrderId: id, version: 1, storageKey: key, bucket: LAB_REPORT_BUCKET,
        uploadedBy: order.reportUploadedBy ?? null,
        uploadedAt: order.reportUploadedAt ?? order.reportReadyAt ?? order.updatedAt,
      },
    })
    versions = [v1]
  }

  const key = labReportObjectKey(id, sniffed.ext, crypto.randomBytes(8).toString('hex'))
  let stored
  try {
    stored = await putPrivateObject({
      bucket: LAB_REPORT_BUCKET, key, body: bytes, contentType: sniffed.contentType,
    })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    log.error({ msg: '[lab.qa.amendments] storage failed:', err: err instanceof Error ? err.message : err })
    return fail({ code: 'STORAGE_ERROR', message: 'Upload failed, please retry' }, 502)
  }

  const version = nextReportVersion(versions)
  const now = new Date()
  const created = await dbx.labReportVersion.create({
    data: {
      labOrderId: id, version, storageKey: stored.path, bucket: LAB_REPORT_BUCKET,
      contentType: sniffed.contentType, sizeBytes: bytes.length,
      uploadedBy: session.userId, uploadedAt: now,
      amendmentReason: reason, amendmentNote: note,
    },
  })
  // Supersede every earlier live version (rows retained, marked only).
  await dbx.labReportVersion.updateMany({
    where: { labOrderId: id, version: { lt: version }, supersededAt: null },
    data: { supersededAt: now, supersededByVersion: version },
  }).catch(() => undefined)

  // Point the order at the amended version (existing columns).
  await dbx.labOrder.update({
    where: { id },
    data: {
      reportStorageKey: stored.path,
      reportBucket: LAB_REPORT_BUCKET,
      reportContentType: sniffed.contentType,
      reportSizeBytes: bytes.length,
      reportUploadedAt: now,
      reportUploadedBy: session.userId,
      reportUrl: makeReportRef(stored.path),
      reportVersion: version,
    },
  }).catch(async (err: unknown) => {
    // Version row exists; if the order pointer failed, audit for repair
    // and fail honestly rather than claiming the amendment is live.
    await db.auditLog.create({
      data: {
        actorId: session.userId, actorRole: session.role,
        action: 'LAB_REPORT_AMENDMENT_ORPHANED', resourceType: 'LabOrder', resourceId: id,
        metadata: JSON.stringify({ version, storageKey: stored.path, error: String((err as Error)?.message || err) }),
      },
    }).catch(() => undefined)
    throw err
  })

  // Patient notification hook (in-app + realtime; SMS fail-closed).
  const notification = reportAmendmentNotification(order.orderCode, version)
  if (order.patient?.userId) {
    await db.notification.create({
      data: {
        userId: order.patient.userId,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        data: JSON.stringify({ orderId: id, ...notification.data }),
      },
    }).catch(() => {})
    await relay({
      channel: channels.user(order.patient.userId),
      event: events.NOTIFICATION,
      payload: { type: notification.type, title: notification.title, message: notification.message, orderId: id },
    }).catch(() => {})
  }
  const templateId = (process.env.MSG91_TEMPLATE_LAB_REPORT_AMENDED || '').trim()
  let smsOutcome = 'not-configured'
  if (templateId && order.patient?.user?.phone) {
    try {
      const { sendSms } = await import('@/lib/messaging')
      await sendSms({
        to: order.patient.user.phone,
        body: `Your lab report for order ${order.orderCode} has been updated. Open the app to download the latest version.`,
        templateId,
        vars: { orderCode: order.orderCode },
      })
      smsOutcome = 'sent'
    } catch (err) {
      smsOutcome = `failed:${(err as { code?: string })?.code || 'UNKNOWN'}`
    }
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: 'LAB_REPORT_AMENDED', resourceType: 'LabOrder', resourceId: id,
      metadata: JSON.stringify({
        orderCode: order.orderCode, labId: lab.id, version, reason,
        supersededVersion: currentReportVersion(versions)?.version ?? null, smsOutcome,
      }),
    },
  }).catch(() => undefined)

  return ok({
    version,
    amendmentReason: reason,
    uploadedAt: now.toISOString(),
    history: reportVersionHistoryDto([...versions, created], 'lab'),
  }, 201)
}

async function getHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  const order = await loadOrder(id)
  if (!order) return notFound('Lab order not found')
  let viewer: 'patient' | 'lab' | 'admin' | null = null
  if (isAdminRole(session.role)) viewer = 'admin'
  else if (isLabStaffRole(session.role)) {
    const lab = await resolveStaffLab(session)
    if (lab && lab.id === order.labId) viewer = 'lab'
  } else if (session.role === 'PATIENT') {
    const patientId = await resolvePatientId(session)
    if (patientId && patientId === order.patientId) viewer = 'patient'
  }
  if (!viewer) return notFound('Lab order not found')

  let versions: any[]
  try {
    versions = await dbx.labReportVersion.findMany({
      where: { labOrderId: id },
      orderBy: { version: 'asc' },
    })
  } catch (err) {
    if (isSchemaPendingError(err) || typeof dbx.labReportVersion?.findMany !== 'function') {
      return fail({ code: 'SCHEMA_PENDING', message: 'Report-version storage is not migrated yet' }, 503)
    }
    throw err
  }

  // Pre-versioning orders: synthesise v1 history from the stored report
  // (read-only; the row is backfilled on first amendment).
  if (versions.length === 0 && existingStorageKey(order)) {
    versions = [{
      version: 1, storageKey: existingStorageKey(order),
      uploadedAt: order.reportUploadedAt ?? order.reportReadyAt ?? order.updatedAt,
      amendmentReason: null, amendmentNote: null, supersededAt: null,
    }]
  }

  return ok({
    orderId: id,
    orderCode: order.orderCode,
    currentVersion: currentReportVersion(versions)?.version ?? null,
    history: reportVersionHistoryDto(versions, viewer),
  })
}

export const POST = withObservability({ name: 'lab.qa.amendments.post' }, postHandler)
export const GET = withObservability({ name: 'lab.qa.amendments.get' }, getHandler)
