import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, forbidden, sessionGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { withRateLimit } from '@/lib/with-rate-limit'
import { validateAndSanitiseUpload } from '@/lib/upload-validation'
import crypto from 'crypto'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { putPrivateObject, getSignedReadUrl, StorageNotConfigured } from '@/lib/storage'

const paramsSchema = z.object({ id: idSchema })

export const runtime = 'nodejs'

const MAX_BYTES = 5 * 1024 * 1024

// POST /api/v1/medicines/[id]/image — upload a REAL product photo
// (multipart `file`) and persist it as the medicine image.
//
// HIGH 23: the previous AI-generated fake-packaging path is REMOVED — an
// invented pack shot for a real medicine is a patient-safety hazard.
// Overwrite is restricted to ADMIN/SUPER_ADMIN or the owner of a VERIFIED
// (APPROVED) pharmacy, the bytes are magic-checked + EXIF-stripped, and
// every overwrite is audited with the previous image URL.
async function uploadHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session

  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  if (!isAdmin) {
    if (session.role !== 'PHARMACY_ADMIN' && session.role !== 'PHARMACIST') {
      return forbidden('Only an admin or a verified pharmacy can change a medicine image')
    }
    const pharmacy = session.pharmacyId
      ? await db.pharmacy.findUnique({ where: { id: session.pharmacyId }, select: { userId: true, verificationStatus: true } })
      : await db.pharmacy.findUnique({ where: { userId: session.userId }, select: { userId: true, verificationStatus: true } })
    if (!pharmacy || pharmacy.userId !== session.userId || pharmacy.verificationStatus !== 'APPROVED') {
      return forbidden('Only an admin or a verified pharmacy owner can change a medicine image')
    }
  }

  const medicine = await db.medicine.findUnique({ where: { id }, select: { id: true, imageUrl: true } })
  if (!medicine) return notFound('Medicine not found')

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) {
    return badRequest('Upload a real product photo as multipart `file`. AI-generated packaging images are not allowed.')
  }
  if (file.size === 0 || file.size > MAX_BYTES) return badRequest('Image must be between 1 byte and 5MB')
  const validated = await validateAndSanitiseUpload({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name,
    declaredContentType: file.type,
    maxBytes: MAX_BYTES,
    allowed: ['png', 'jpg', 'webp'],
  })
  if (!validated.ok) return badRequest(validated.error)

  // Object storage, not local disk: Render's filesystem is ephemeral,
  // so public/generated writes vanished on restart/redeploy.
  const hash = crypto.createHash('sha256').update(validated.upload.body).digest('hex').slice(0, 16)
  const filename = `${medicine.id}-${hash}.${validated.upload.ext}`
  let imageUrl: string
  try {
    // Backblaze bucket is private: store privately and serve through
    // this route (GET below redirects to a short-lived signed URL),
    // so the catalogue photo actually displays instead of 403.
    await putPrivateObject({
      bucket: 'medicine-images',
      key: filename,
      body: validated.upload.body,
      contentType: validated.upload.contentType,
    })
    imageUrl = `/api/v1/medicines/${medicine.id}/image?v=${hash}.${validated.upload.ext}`
  } catch (e) {
    if (e instanceof StorageNotConfigured) {
      return badRequest('Image storage is not configured on the server. Configure S3 or Supabase storage.')
    }
    throw e
  }

  const updated = await db.medicine.update({ where: { id }, data: { imageUrl } })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'MEDICINE_IMAGE_UPLOADED',
      resourceType: 'Medicine',
      resourceId: id,
      metadata: JSON.stringify({
        previousImageUrl: medicine.imageUrl,
        imageUrl,
        contentType: validated.upload.contentType,
        sizeBytes: validated.upload.sizeBytes,
      }),
    },
  })

  return ok({ medicine: updated, imageUrl })
}

export const POST = withObservability(
  { name: 'medicines.image.upload' },
  withRateLimit(
    { limit: 10, windowSec: 60, name: 'medicine-image-upload', message: 'Too many image uploads. Please slow down.' },
    uploadHandler,
  ),
)

// GET /api/v1/medicines/[id]/image?v=<hash>.<ext> — public catalogue
// photo read: redirect to a short-lived signed URL for the private
// Backblaze object. The hash in `v` is the content hash from upload,
// so the object key is reconstructed without trusting user input
// beyond a strict pattern.
async function readHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const v = req.nextUrl.searchParams.get('v') || ''
  if (!/^[a-f0-9]{16}\.(png|jpg|webp)$/.test(v)) return notFound('Medicine image not found')
  const medicine = await db.medicine.findUnique({ where: { id }, select: { imageUrl: true } })
  if (!medicine?.imageUrl || !medicine.imageUrl.includes(`v=${v}`)) return notFound('Medicine image not found')
  try {
    const signed = await getSignedReadUrl('medicine-images', `${id}-${v}`, 3600)
    return Response.redirect(new URL(signed, req.url), 302)
  } catch (e) {
    if (e instanceof StorageNotConfigured) return notFound('Medicine image not found')
    throw e
  }
}

export const GET = withObservability({ name: 'medicines.image.read' }, readHandler)
