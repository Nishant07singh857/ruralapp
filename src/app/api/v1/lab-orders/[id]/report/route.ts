import { NextRequest } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, forbidden, fail, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { withRateLimit } from '@/lib/with-rate-limit'
import { putPrivateObject, getSignedReadUrl, StorageNotConfigured } from '@/lib/storage'
import {
  LAB_REPORT_BUCKET,
  LAB_REPORT_MAX_BYTES,
  isAdminRole,
  isLabStaffRole,
  labReportAccess,
  labReportObjectKey,
  labReportUploadBlockReason,
  makeReportRef,
  parseReportRef,
} from '@/lib/lab'
import { validateAndSanitiseUpload } from '@/lib/upload-validation'
import {
  labOrderDto,
  labOrderInclude,
  notifyLabOrderStatus,
  resolvePatientId,
  resolveStaffLab,
} from '@/lib/lab-server'
import { z } from 'zod'
import { qcReleaseGate } from '@/lib/lab-qa'
import { parseParams, idSchema, validateInput } from '@/lib/validation'
import { log } from '@/lib/logger'

const paramsSchema = z.object({ id: idSchema })
const uploadFormSchema = z.object({
  file: z.instanceof(File, { message: '`file` field is required' }),
})

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SIGNED_URL_TTL_SEC = 300

async function loadOrder(id: string) {
  return db.labOrder.findUnique({
    where: { id },
    include: {
      lab: true,
      test: true,
      patient: {
        include: {
          user: { select: { id: true, name: true, phone: true, preferredLanguage: true } },
        },
      },
    },
  })
}

// POST /api/v1/lab-orders/[id]/report — upload the report file (multipart
// `file`: PDF/PNG/JPG/WebP, max 10MB, magic-byte sniffed). Lab staff of
// the owning lab or admin only; order must be PROCESSING (moves to
// REPORT_READY + patient notified) or REPORT_READY (correction re-upload).
// The file goes to PRIVATE storage; only a `private://lab-reports/<key>`
// reference is stored on the order. Fail-closed when storage is
// unconfigured in production (503, nothing faked).
async function uploadReportHandler(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN', 'LAB_ADMIN', 'LAB_OPERATOR'])
  if (!gate.session) return gate.response
  const session = gate.session

  const order = await loadOrder(id)
  if (!order) return notFound('Lab order not found')
  if (isLabStaffRole(session.role)) {
    const lab = await resolveStaffLab(session)
    if (!lab || lab.id !== order.labId) return notFound('Lab order not found')
  } else if (!isAdminRole(session.role)) {
    return forbidden('Access denied')
  }

  const statusBlock = labReportUploadBlockReason(order.status)
  if (statusBlock) return badRequest(statusBlock)

  // Diagnostics QA (180d): daily QC must pass before results release.
  // LAB_QC_REQUIRED=false is an explicit operator opt-out (documented);
  // default fail-closed, including pre-migration (no QC table = no QC).
  if (process.env.LAB_QC_REQUIRED !== 'false') {
    let qcLogs: any[] = []
    try {
      qcLogs = await (db as any).labQcLog.findMany({
        where: { labId: order.labId, testId: order.testId, recordedAt: { gte: new Date(Date.now() - 36 * 3600 * 1000) } },
        orderBy: { recordedAt: 'asc' },
      })
    } catch { qcLogs = [] }
    const gate = qcReleaseGate({ testId: order.testId, qcLogs })
    if (!gate.allowed) return badRequest(gate.reason || 'QC gate blocked report release')
  }

  const form = await req.formData().catch(() => null)
  if (!form) return badRequest('multipart/form-data expected')
  const parsedForm = validateInput(uploadFormSchema, { file: form.get('file') })
  if (!parsedForm.ok) return parsedForm.response
  const file = form.get('file') as File
  if (file.size === 0) return badRequest('Report file is empty')
  if (file.size > LAB_REPORT_MAX_BYTES) {
    return badRequest(`Report file too large (max ${LAB_REPORT_MAX_BYTES / 1024 / 1024}MB)`)
  }

  // Shared validator (audit item 19): magic-byte sniff; images also
  // sharp-decoded + EXIF-stripped, PDFs stored byte-identical.
  const validated = await validateAndSanitiseUpload({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name,
    declaredContentType: file.type,
    maxBytes: LAB_REPORT_MAX_BYTES,
  })
  if (!validated.ok) {
    return badRequest('Unsupported report file. Upload a PDF or image (PNG/JPG/WebP) report.')
  }
  const sniffed = validated.upload

  const objectKey = labReportObjectKey(id, sniffed.ext, crypto.randomBytes(12).toString('hex'))
  let stored
  try {
    stored = await putPrivateObject({
      bucket: LAB_REPORT_BUCKET,
      key: objectKey,
      body: sniffed.body,
      contentType: sniffed.contentType,
      signedUrlTtlSec: SIGNED_URL_TTL_SEC,
    })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail(
        { code: err.code, message: 'Private report storage is not configured on this server' },
        503,
      )
    }
    log.error({ msg: '[lab report] storage failed:', err: err instanceof Error ? err.message : err })
    return fail({ code: 'STORAGE_ERROR', message: 'Report upload failed, please retry' }, 502)
  }

  const isReupload = order.status === 'REPORT_READY'
  // Guard on the status we checked so a concurrent cancel/deliver wins.
  const { count } = await db.labOrder.updateMany({
    where: { id, status: order.status },
    data: { reportUrl: makeReportRef(stored.path), status: 'REPORT_READY' },
  })
  if (count === 0) {
    // Object is orphaned in private storage (no delete API yet); audit it
    // so it can be swept, and tell the lab honestly.
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'LAB_REPORT_UPLOAD_ORPHANED',
        resourceType: 'LabOrder',
        resourceId: id,
        metadata: JSON.stringify({ bucket: LAB_REPORT_BUCKET, key: stored.path }),
      },
    }).catch(() => {})
    return fail({ code: 'CONFLICT', message: 'Order status changed — refresh and retry' }, 409)
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: isReupload ? 'LAB_REPORT_REUPLOADED' : 'LAB_REPORT_UPLOADED',
      resourceType: 'LabOrder',
      resourceId: id,
      // No original filename (can carry PHI); key + size + type only.
      metadata: JSON.stringify({
        orderCode: order.orderCode,
        bucket: LAB_REPORT_BUCKET,
        key: stored.path,
        size: sniffed.sizeBytes,
        contentType: sniffed.contentType,
        backend: stored.backend,
      }),
    },
  })

  await notifyLabOrderStatus({
    orderId: id,
    orderCode: order.orderCode,
    testName: order.test.name,
    status: 'REPORT_READY',
    patientUserId: order.patient.userId,
    patientPhone: order.patient.user?.phone,
    patientLang: order.patient.user?.preferredLanguage,
  })

  const updated = await db.labOrder.findUnique({ where: { id }, include: labOrderInclude })
  return ok({
    order: labOrderDto(updated as never, isAdminRole(session.role) ? 'admin' : 'lab'),
    // Short-lived preview for the uploader only.
    signedUrl: stored.signedUrl,
    signedUrlExpiresAt: stored.signedUrlExpiresAt,
  })
}

// GET /api/v1/lab-orders/[id]/report — patient report view/download.
// Mints a short-lived (5 min) signed URL after the ownership check in
// labReportAccess(): owning patient (REPORT_READY/DELIVERED), owning lab
// staff, or admin. Legacy external report URLs are never served.
async function downloadReportHandler(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const gate = await roleGate(req, ['PATIENT', 'ADMIN', 'SUPER_ADMIN', 'LAB_ADMIN', 'LAB_OPERATOR'])
  if (!gate.session) return gate.response
  const session = gate.session

  const order = await loadOrder(id)
  if (!order) return notFound('Lab order not found')

  const viewer = {
    role: session.role,
    patientId: session.role === 'PATIENT' ? await resolvePatientId(session) : null,
    labId: isLabStaffRole(session.role) ? (await resolveStaffLab(session))?.id ?? null : null,
  }
  const access = labReportAccess(viewer, order)
  if (!access.allowed) {
    if (access.reason === 'no-report') return notFound('Report not uploaded yet')
    if (access.reason === 'legacy-report') {
      return fail(
        {
          code: 'LEGACY_REPORT',
          message: 'This report was stored as an external link and cannot be served safely. Ask the lab to re-upload it.',
        },
        410,
      )
    }
    if (access.reason === 'not-ready') return badRequest('Report is not ready yet')
    return notFound('Lab order not found')
  }

  const ref = parseReportRef(order.reportUrl)
  if (ref.kind !== 'private') return notFound('Report not uploaded yet')

  let signedUrl: string
  try {
    signedUrl = await getSignedReadUrl(ref.bucket, ref.key, SIGNED_URL_TTL_SEC)
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail(
        { code: err.code, message: 'Private report storage is not configured on this server' },
        503,
      )
    }
    return fail({ code: 'STORAGE_ERROR', message: 'Could not create report download link' }, 502)
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'LAB_REPORT_ACCESSED',
      resourceType: 'LabOrder',
      resourceId: id,
      metadata: JSON.stringify({ orderCode: order.orderCode, via: access.via }),
    },
  }).catch(() => {})

  return ok({
    signedUrl,
    signedUrlExpiresAt: new Date(Date.now() + SIGNED_URL_TTL_SEC * 1000).toISOString(),
    orderCode: order.orderCode,
    testName: order.test.name,
    status: order.status,
  })
}

export const POST = withObservability(
  { name: 'lab-orders.report.upload' },
  withRateLimit(
    { limit: 30, windowSec: 60, name: 'lab-report-upload', message: 'Too many uploads. Please slow down.' },
    uploadReportHandler,
  ),
)
export const GET = withObservability({ name: 'lab-orders.report.download' }, downloadReportHandler)
