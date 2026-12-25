import { NextRequest } from 'next/server'
import crypto from 'crypto'
import { ok, badRequest, fail } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { putPrivateObject, StorageNotConfigured } from '@/lib/storage'
import { validateAndSanitiseUpload } from '@/lib/upload-validation'
import { z } from 'zod'
import { log } from '@/lib/logger'

const fileMetaSchema = z.object({
  name: z.string().min(1).max(255),
  type: z.string().max(100),
  size: z.number().int().positive().max(10 * 1024 * 1024),
})

// POST /api/v1/uploads/licence-application — partner applicants have no
// account yet, so licence evidence cannot go through the session-bound
// upload route, and asking a village pharmacy to host its licence on a
// public https link (the old flow) exposed the document to the world.
// This endpoint accepts ONE licence file (PDF/photo, magic-byte checked,
// images re-encoded without EXIF), stores it privately under
// applications/<random>, and returns the internal document URL that
// /auth/register-request accepts and only an admin session can open
// (signed-read route). Rate-limited hard; no listing, no read access.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const BUCKET = 'pharmacy-documents'
const MAX_MB = 10
const CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
}

async function handler(req: NextRequest) {
  const form = await req.formData().catch(() => null)
  if (!form) return badRequest('multipart/form-data expected')
  const file = form.get('file')
  if (!(file instanceof File)) return badRequest('`file` field is required')
  const meta = fileMetaSchema.safeParse({ name: file.name, type: file.type, size: file.size })
  if (!meta.success) return badRequest(`File is empty or too large (max ${MAX_MB}MB)`)

  const validated = await validateAndSanitiseUpload({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name,
    declaredContentType: file.type,
    maxBytes: MAX_MB * 1024 * 1024,
  })
  if (!validated.ok) return badRequest(validated.error)

  const ext = validated.upload.ext
  const objectPath = `applications/${Date.now()}-${crypto.randomBytes(12).toString('hex')}.${ext}`
  try {
    await putPrivateObject({
      bucket: BUCKET,
      key: objectPath,
      body: validated.upload.body,
      contentType: CONTENT_TYPES[ext],
    })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    log.error({ msg: '[uploads/licence-application] storage failed:', err: err instanceof Error ? err.message : err })
    return fail({ code: 'STORAGE_ERROR', message: 'Upload failed, please retry' }, 502)
  }

  return ok({
    documentUrl: `/api/v1/uploads/prescription?bucket=${BUCKET}&path=${encodeURIComponent(objectPath)}&redirect=1`,
    path: objectPath,
    bucket: BUCKET,
  })
}

export const POST = withApiErrorEnvelope(
  withRateLimit(
    { limit: 5, windowSec: 60, name: 'uploads-licence-application', failClosed: true, message: 'Too many uploads. Please slow down.' },
    handler,
  ),
)
