import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { withRateLimit } from '@/lib/with-rate-limit'
import { writeFile, mkdir } from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const generateHandlerParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/medicines/[id]/image — generate an AI product image for the
// medicine and persist its public URL on the medicine record.
// Uses z-ai-web-dev-sdk (server-side only).
// Allowed roles: ADMIN, SUPER_ADMIN, PHARMACY_ADMIN, PHARMACIST.
async function generateHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, generateHandlerParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN', 'PHARMACY_ADMIN', 'PHARMACIST'])
  if (!session) return badRequest('Authentication required')

  const medicine = await db.medicine.findUnique({ where: { id } })
  if (!medicine) return notFound('Medicine not found')

  // Build the prompt
  const promptParts = [
    'Pharmaceutical product packaging for',
    medicine.name,
  ]
  if (medicine.form) promptParts.push(medicine.form)
  if (medicine.strength) promptParts.push(medicine.strength)
  if (medicine.manufacturer) {
    promptParts.push(`${medicine.manufacturer} brand`)
  }
  promptParts.push(
    'clean medical product photography on white background, professional packaging, high quality, detailed'
  )
  const prompt = promptParts.join(', ')

  // Audit log BEFORE invoking AI so we have a record even if the call fails
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'MEDICINE_IMAGE_GENERATED',
      resourceType: 'Medicine',
      resourceId: id,
      metadata: JSON.stringify({ prompt }),
    },
  })

  let imageBuffer: Buffer
  try {
    const ZAI = (await import('z-ai-web-dev-sdk')).default
    const zai = await ZAI.create()
    const response = await zai.images.generations.create({
      prompt,
      size: '1024x1024',
    })
    const base64 = response?.data?.[0]?.base64
    if (!base64) throw new Error('No image returned from AI')
    imageBuffer = Buffer.from(base64, 'base64')
  } catch (e: any) {
    console.error('[medicines/image] generation failed:', e)
    return ok({ error: e?.message || 'Image generation failed' }, 500)
  }

  // Persist the image to /public/generated/medicines/{id}.png
  const dir = path.join(process.cwd(), 'public', 'generated', 'medicines')
  await mkdir(dir, { recursive: true })
  // Hash the prompt + image so we cache it; use medicine id for stable URL
  const fileHash = crypto.createHash('md5').update(prompt).digest('hex').slice(0, 8)
  const filename = `${medicine.id}-${fileHash}.png`
  const filepath = path.join(dir, filename)
  await writeFile(filepath, imageBuffer)

  // Public URL (relative to the Next.js origin)
  const imageUrl = `/generated/medicines/${filename}`

  // Update the medicine record
  const updated = await db.medicine.update({
    where: { id },
    data: { imageUrl },
  })

  return ok({ medicine: updated, imageUrl })
}

export const POST = withObservability(
  { name: 'medicines.image.generate' },
  withRateLimit(
    { limit: 10, windowSec: 60, name: 'medicine-image-gen', message: 'Too many image generation requests. Please slow down.' },
    generateHandler,
  ),
)
