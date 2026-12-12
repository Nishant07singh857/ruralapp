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
  if (file.size > MAX_MB * 1024 * 1024) return badRequest(`File too large (max ${MAX_MB}MB)`)
  const isImage = file.type.startsWith('image/')
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  if (!isImage && !isPdf) {
    return badRequest('Unsupported file type. Only images (PNG/JPG/WebP) or PDF are allowed.')
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  // Magic-byte verification — client file.type/name are never trusted
  // (SVG/HTML spoofing would otherwise land in PHI buckets).
  const magicExt =
    buffer.subarray(0, 4).toString('latin1') === '%PDF' ? 'pdf'
    : buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 ? 'png'
    : buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff ? 'jpg'
    : buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP' ? 'webp'
    : null
  if (!magicExt) return badRequest('Unsupported file content. Only PNG/JPG/WebP/PDF are allowed.')
  const ext = magicExt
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
    console.error('[uploads/prescription] storage failed:', err instanceof Error ? err.message : err)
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
      metadata: JSON.stringify({ bucket, size: file.size, type: file.type, backend: stored.backend }),
    },
  }).catch((e) => console.warn('[uploads/prescription] audit log failed:', e?.message))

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
// Ownership-checked signed-URL minting: only the uploader (path is
// prefixed with their userId) or an admin may read. Everyone else gets
// 404. With download=1&exp=&token= (local dev backend only) streams the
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
  if (!isAdmin && !objectPath.startsWith(`${session.userId}/`)) return notFound('File not found')

  if (req.nextUrl.searchParams.get('download') === '1') {
    const exp = Number(req.nextUrl.searchParams.get('exp') || 0)
    const token = req.nextUrl.searchParams.get('token') || ''
    if (!verifyLocalReadToken(bucket, objectPath, exp, token)) return notFound('File not found')
    try {
      const data = await readLocalObject(bucket, objectPath)
      const ext = objectPath.split('.').pop()?.toLowerCase() || ''
      return new NextResponse(new Uint8Array(data), {
        headers: {
          'Content-Type': CONTENT_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'private, no-store',
          'Content-Disposition': 'inline',
        },
      })
    } catch {
      return notFound('File not found')
    }
  }

  try {
    const signedUrl = await getSignedReadUrl(bucket, objectPath, 300)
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
