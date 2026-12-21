import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, forbidden, sessionGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { withRateLimit } from '@/lib/with-rate-limit'
import { validateAndSanitiseUpload } from '@/lib/upload-validation'
import { writeFile, mkdir } from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'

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

  const dir = path.join(process.cwd(), 'public', 'generated', 'medicines')
  await mkdir(dir, { recursive: true })
  const hash = crypto.createHash('sha256').update(validated.upload.body).digest('hex').slice(0, 16)
  const filename = `${medicine.id}-${hash}.${validated.upload.ext}`
  await writeFile(path.join(dir, filename), validated.upload.body)
  const imageUrl = `/generated/medicines/${filename}`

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
