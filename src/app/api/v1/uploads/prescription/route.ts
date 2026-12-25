import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized, notFound, fail, getSession } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { withRateLimit } from '@/lib/with-rate-limit'
import { putPrivateObject, getSignedReadUrl, readLocalObject, verifyLocalReadToken, StorageNotConfigured } from '@/lib/storage'
import { emitEvent } from '@/lib/analytics'
import crypto from 'crypto'
import { z } from 'zod'
import { parseQuery, validateInput } from '@/lib/validation'
import { validateAndSanitiseUpload } from '@/lib/upload-validation'
import { checkPrescriptionAccess, logPrescriptionAccess } from '@/lib/prescription-read-access'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const signedReadHandlerQuerySchema = z.object({
  bucket: z.string().max(500).optional(),
  path: z.string().max(500).optional(),
  download: z.string().max(500).optional(),
  exp: z.string().max(500).optional(),
  token: z.string().max(4096).optional(),
})


export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ALLOWED_BUCKETS = ['prescriptions', 'lab-reports', 'profile-images', 'doctor-documents', 'pharmacy-documents']

// Input validation (zod): multipart `file` must be a file; `bucket`, when
// sent, must be one of the allow-listed buckets.
const uploadFormSchema = z.object({
  file: z.instanceof(File, { message: '`file` field is required' }),
  bucket: z.enum(['prescriptions', 'lab-reports', 'profile-images', 'doctor-documents', 'pharmacy-documents']).optional(),
})
const CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
}

// POST /api/v1/uploads/prescription — multipart/form-data with `file`.
// Files are PHI: stored privately via src/lib/storage.ts (S3/Supabase
// signed URLs; local disk dev-only, fail-closed in production). The
// response `url` is a SHORT-LIVED signed URL for immediate preview;
// persist `path` and re-mint via GET below after ownership checks.
// There is deliberately no public-URL fallback anymore.
async function uploadPrescriptionHandler(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')

  const form = await req.formData().catch(() => null)
  if (!form) return badRequest('multipart/form-data expected')
  const parsedForm = validateInput(uploadFormSchema, {
    file: form.get('file'),
    bucket: form.get('bucket') ?? undefined,
  })
  if (!parsedForm.ok) return parsedForm.response
  const file = form.get('file')
  const bucket = (form.get('bucket') as string) || 'prescriptions'
  if (!ALLOWED_BUCKETS.includes(bucket)) return badRequest('Invalid upload bucket')
  // Bucket <-> role binding (server-side): a patient cannot write into
  // lab/doctor/pharmacy document buckets.
  const BUCKET_ROLES: Record<string, string[]> = {
    prescriptions: ['PATIENT', 'DOCTOR', 'PHARMACY_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
    'lab-reports': ['LAB_ADMIN', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'],
    'profile-images': ['PATIENT', 'DOCTOR', 'PHARMACY_ADMIN', 'LAB_ADMIN', 'DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN'],
    'doctor-documents': ['DOCTOR', 'ADMIN', 'SUPER_ADMIN'],
    'pharmacy-documents': ['PHARMACY_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
  }
  if (!BUCKET_ROLES[bucket]?.includes(session.role)) {
    return badRequest('This role cannot upload to that bucket')
  }
  if (!(file instanceof File)) return badRequest('`file` field is required')

  const MAX_MB = 10
  if (file.size === 0) return badRequest('File is empty')
  if (file.size > MAX_MB * 1024 * 1024) return badRequest(`File too large (max ${MAX_MB}MB)`)
  // Magic-byte + declared-type/extension agreement + image decode; images
  // are re-encoded WITHOUT EXIF/GPS/XMP (prescription photos carry location
  // PHI) with orientation baked in. Client type/name alone never trusted.
  const validated = await validateAndSanitiseUpload({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name,
    declaredContentType: file.type,
    maxBytes: MAX_MB * 1024 * 1024,
  })
  if (!validated.ok) return badRequest(validated.error)
  const buffer = validated.upload.body
  const ext = validated.upload.ext
  const safeName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`
  const objectPath = `${session.userId}/${safeName}`

  let stored
  try {
    stored = await putPrivateObject({
      bucket,
      key: objectPath,
      body: buffer,
      contentType: CONTENT_TYPES[ext], // server-derived, never client-sent
    })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    log.error({ msg: '[uploads/prescription] storage failed:', err: err instanceof Error ? err.message : err })
    return fail({ code: 'STORAGE_ERROR', message: 'Upload failed, please retry' }, 502)
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'PRESCRIPTION_FILE_UPLOAD',
      resourceType: 'File',
      resourceId: stored.path,
      // No original file name: filenames can carry patient/medicine PHI.
      metadata: JSON.stringify({ bucket, size: buffer.length, type: validated.upload.contentType, backend: stored.backend }),
    },
  }).catch((e) => log.warn({ msg: '[uploads/prescription] audit log failed:', err: e?.message }))

  void emitEvent({
    event: 'prescription_uploaded',
    aggregateType: 'prescription',
    aggregateId: stored.path,
    actorId: session.userId,
    metadata: { role: session.role, source: bucket },
  })

  return ok({
    url: stored.signedUrl,
    signedUrlExpiresAt: stored.signedUrlExpiresAt,
    path: stored.path,
    bucket,
    backend: stored.backend,
  })
}

// GET /api/v1/uploads/prescription?bucket=&path=
// Ownership-checked signed-URL minting: the uploader (path prefixed with
// their userId), an admin, or — for prescription files — a treating
// doctor / dispensing pharmacy with consent or a care relationship
// (access-logged, see prescription-read-access). Everyone else gets 404. With download=1&exp=&token= (local dev backend only) streams the
// file after HMAC verification — that URL is what getSignedReadUrl
// returns for the local backend.
async function signedReadHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, signedReadHandlerQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')

  const bucket = req.nextUrl.searchParams.get('bucket') || 'prescriptions'
  const objectPath = req.nextUrl.searchParams.get('path') || ''
  if (!ALLOWED_BUCKETS.includes(bucket) || !objectPath || objectPath.includes('..')) {
    return badRequest('bucket and path are required')
  }
  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  const isUploader = objectPath.startsWith(`${session.userId}/`)
  if (!isAdmin && !isUploader) {
    // Treating doctor / dispensing pharmacy (HIGH 23): grant only via the
    // prescription this file belongs to — prescribing doctor, routed or
    // order-linked pharmacy, or active patient consent — access-logged.
    // The file is linked by PrescriptionDocument.storagePath or by the
    // storage path embedded in Prescription.documentUrl (signed URL).
    if (bucket !== 'prescriptions') return notFound('File not found')
    const doc = await (db as any).prescriptionDocument
      .findFirst({ where: { storagePath: objectPath }, select: { prescriptionId: true } })
      .catch(() => null)
    const rx = doc
      ? await db.prescription.findUnique({
          where: { id: doc.prescriptionId },
          select: { id: true, patientId: true, doctorId: true, pharmacyId: true },
        })
      : await db.prescription.findFirst({
          where: { documentUrl: { contains: objectPath } },
          select: { id: true, patientId: true, doctorId: true, pharmacyId: true },
        })
    if (!rx) return notFound('File not found')
    const access = await checkPrescriptionAccess(session as any, rx)
    if (!access.allowed) return notFound('File not found')
    await logPrescriptionAccess({
      prescriptionId: rx.id, actorId: session.userId, actorRole: session.role,
      basis: access.basis, action: 'FILE_READ',
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    })
  }

  if (req.nextUrl.searchParams.get('download') === '1') {
    const exp = Number(req.nextUrl.searchParams.get('exp') || 0)
    const token = req.nextUrl.searchParams.get('token') || ''
    if (!verifyLocalReadToken(bucket, objectPath, exp, token)) return notFound('File not found')
    try {
      const data = await readLocalObject(bucket, objectPath)
      const ext = objectPath.split('.').pop()?.toLowerCase() || ''
      // PDFs are never served inline in the app origin (audit C-H10:
      // active-content PDFs); attachment + CSP sandbox + nosniff.
      // Images (EXIF-stripped re-encodes) may render inline.
      const isPdf = ext === 'pdf'
      return new NextResponse(new Uint8Array(data), {
        headers: {
          'Content-Type': CONTENT_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'private, no-store',
          'Content-Disposition': isPdf ? 'attachment; filename="document.pdf"' : 'inline',
          'X-Content-Type-Options': 'nosniff',
          ...(isPdf ? { 'Content-Security-Policy': "sandbox; default-src 'none'" } : {}),
        },
      })
    } catch {
      return notFound('File not found')
    }
  }

  try {
    const signedUrl = await getSignedReadUrl(bucket, objectPath, 300)
    // redirect=1 lets an admin open a stored licence document URL
    // directly in the browser (auth checks above already passed).
    if (req.nextUrl.searchParams.get('redirect') === '1') {
      return NextResponse.redirect(signedUrl)
    }
    return ok({ url: signedUrl, signedUrlExpiresAt: new Date(Date.now() + 300_000).toISOString(), path: objectPath, bucket })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    return fail({ code: 'STORAGE_ERROR', message: 'Could not create signed URL' }, 502)
  }
}

export const POST = withObservability(
  { name: 'uploads.prescription' },
  withRateLimit(
    { limit: 30, windowSec: 60, name: 'uploads-prescription', message: 'Too many uploads. Please slow down.' },
    uploadPrescriptionHandler,
  ),
)

export const GET = withObservability({ name: 'uploads.prescription.signed-read' }, signedReadHandler)
