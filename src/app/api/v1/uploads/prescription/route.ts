import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized } from '@/lib/api'
import { getSession } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { withRateLimit } from '@/lib/with-rate-limit'
import { writeFile, mkdir } from 'fs/promises'
import path from 'path'
import crypto from 'crypto'

export const runtime = 'nodejs'

// POST /api/v1/uploads/prescription — multipart/form-data with `file`
// Auth: any logged-in user
// Validates: max 10 MB, types: image/* or application/pdf
// Uploads to Supabase Storage bucket `prescriptions` if available, with graceful
// fallback to local /public/uploads/prescriptions/ if Supabase fails.
// Returns: { url, path }
async function uploadPrescriptionHandler(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')

  const form = await req.formData().catch(() => null)
  if (!form) return badRequest('multipart/form-data expected')
  const file = form.get('file')
  const bucket = (form.get('bucket') as string) || 'prescriptions'
  // Validate bucket against whitelist to prevent path traversal
  const ALLOWED_BUCKETS = ['prescriptions', 'lab-reports', 'profile-images', 'doctor-documents', 'pharmacy-documents']
  if (!ALLOWED_BUCKETS.includes(bucket)) {
    return badRequest('Invalid upload bucket')
  }
  if (!(file instanceof File)) return badRequest('`file` field is required')

  // Validation
  const MAX_MB = 10
  if (file.size > MAX_MB * 1024 * 1024) {
    return badRequest(`File too large (max ${MAX_MB}MB)`)
  }
  const isImage = file.type.startsWith('image/')
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  if (!isImage && !isPdf) {
    return badRequest('Unsupported file type. Only images (PNG/JPG/WebP) or PDF are allowed.')
  }

  // Read file bytes
  const arrayBuffer = await file.arrayBuffer()
  const buffer = Buffer.from(arrayBuffer)
  // Determine extension
  const ext = isPdf
    ? 'pdf'
    : (file.name.split('.').pop() || (file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg')).toLowerCase()
  const safeName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`
  const objectPath = `${session.userId}/${safeName}`

  // Try Supabase first
  let url: string | null = null
  let storedPath: string | null = null
  let storageBackend: 'supabase' | 'local' | 'none' = 'none'
  try {
    const { uploadFile } = await import('@/lib/supabase')
    const up = await uploadFile(bucket, objectPath, buffer, file.type || (isPdf ? 'application/pdf' : 'image/jpeg'))
    url = up.url
    storedPath = up.path
    storageBackend = 'supabase'
  } catch (supErr: any) {
    // Supabase failed (bucket missing, RLS, env not set, etc.). Fall back to local file system.
    console.warn('[uploads/prescription] Supabase failed, falling back to local:', supErr?.message)
    try {
      const dir = path.join(process.cwd(), 'public', 'uploads', bucket)
      await mkdir(dir, { recursive: true })
      const userIdDir = path.join(dir, session.userId)
      await mkdir(userIdDir, { recursive: true })
      const localFile = path.join(userIdDir, safeName)
      await writeFile(localFile, buffer)
      url = `/uploads/${bucket}/${session.userId}/${safeName}`
      storedPath = `${session.userId}/${safeName}`
      storageBackend = 'local'
    } catch (localErr: any) {
      console.error('[uploads/prescription] local fallback failed:', localErr)
      return badRequest(`Upload failed: ${supErr?.message || 'storage error'}`)
    }
  }

  // Audit log
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'PRESCRIPTION_FILE_UPLOAD',
      resourceType: 'File',
      resourceId: storedPath || '',
      metadata: JSON.stringify({
        bucket,
        originalName: file.name,
        size: file.size,
        type: file.type,
        backend: storageBackend,
      }),
    },
  }).catch((e) => {
    // Audit log failure is non-fatal
    console.warn('[uploads/prescription] audit log failed:', e?.message)
  })

  return ok({ url, path: storedPath, backend: storageBackend })
}

export const POST = withObservability(
  { name: 'uploads.prescription' },
  withRateLimit(
    { limit: 30, windowSec: 60, name: 'uploads-prescription', message: 'Too many uploads. Please slow down.' },
    uploadPrescriptionHandler,
  ),
)

// Export a marker so Next.js treats this as a multipart-friendly route
export const dynamic = 'force-dynamic'
