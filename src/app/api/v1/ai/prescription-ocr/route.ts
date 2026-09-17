import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

const SAFETY_WARNING =
  'AI extraction is assistance only. Pharmacist must verify before dispensing.'

const SYSTEM_PROMPT = `You are an OCR assistant for a rural Indian healthcare platform called Swasth.
Your job is to read a prescription image and extract structured information in STRICT JSON format only.

Return ONLY a JSON object (no markdown, no prose, no \`\`\`json fences) with this exact schema:
{
  "doctorName": string | null,
  "doctorRegNumber": string | null,
  "doctorQualifications": string | null,
  "patientName": string | null,
  "patientAge": string | null,
  "patientWeight": string | null,
  "issuedAt": string | null,           // ISO date if visible (YYYY-MM-DD) else null
  "diagnosis": string | null,
  "notes": string | null,
  "medicines": [
    {
      "medicineName": string,
      "strength": string | null,
      "dosage": string | null,
      "frequency": string | null,
      "duration": string | null,
      "quantity": number | null,
      "instructions": string | null
    }
  ]
}

Rules:
- Only output JSON. No explanation.
- If a field is not visible, use null (string fields) or empty array (medicines).
- Do not invent data. If handwriting is illegible, return null.
- Preserve the exact medicine names as written (brand or generic).
- If quantity is written (e.g. "2 strips", "30 tablets"), extract the number only.
- Issued date MUST be YYYY-MM-DD if you can parse it; otherwise null.`

interface ExtractedPrescription {
  doctorName: string | null
  doctorRegNumber: string | null
  doctorQualifications: string | null
  patientName: string | null
  patientAge: string | null
  patientWeight: string | null
  issuedAt: string | null
  diagnosis: string | null
  notes: string | null
  medicines: Array<{
    medicineName: string
    strength: string | null
    dosage: string | null
    frequency: string | null
    duration: string | null
    quantity: number | null
    instructions: string | null
  }>
}

function safeParseExtracted(raw: string): { extracted: ExtractedPrescription; rawText: string } {
  // Strip code fences if present
  let cleaned = raw.trim()
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  }
  // Extract the first {...} block to be resilient against prose wrappers
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first >= 0 && last > first) {
    cleaned = cleaned.slice(first, last + 1)
  }
  let parsed: any = null
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    parsed = null
  }
  const extracted: ExtractedPrescription = {
    doctorName: parsed?.doctorName ?? null,
    doctorRegNumber: parsed?.doctorRegNumber ?? null,
    doctorQualifications: parsed?.doctorQualifications ?? null,
    patientName: parsed?.patientName ?? null,
    patientAge: parsed?.patientAge ?? null,
    patientWeight: parsed?.patientWeight ?? null,
    issuedAt: parsed?.issuedAt ?? null,
    diagnosis: parsed?.diagnosis ?? null,
    notes: parsed?.notes ?? null,
    medicines: Array.isArray(parsed?.medicines)
      ? parsed.medicines.map((m: any) => ({
          medicineName: String(m?.medicineName ?? ''),
          strength: m?.strength ?? null,
          dosage: m?.dosage ?? null,
          frequency: m?.frequency ?? null,
          duration: m?.duration ?? null,
          quantity: typeof m?.quantity === 'number' ? m.quantity : null,
          instructions: m?.instructions ?? null,
        }))
      : [],
  }
  return { extracted, rawText: raw }
}

export async function prescriptionOcrHandler(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'FAMILY_MEMBER', 'PHARMACIST', 'PHARMACY_ADMIN', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  let imageForm: FormData | null = null
  let imageUrl: string | null = null
  const contentType = req.headers.get('content-type') || ''

  try {
    if (contentType.includes('multipart/form-data')) {
      imageForm = await req.formData()
      const file = imageForm.get('file')
      const urlField = imageForm.get('imageUrl')
      if (file && file instanceof File) {
        // Will convert below
      } else if (urlField && typeof urlField === 'string') {
        imageUrl = urlField
      } else {
        return badRequest('file (image) or imageUrl is required')
      }
    } else {
      // JSON body
      const body = await req.json().catch(() => ({} as any))
      if (body?.imageUrl) {
        imageUrl = String(body.imageUrl)
      } else {
        return badRequest('file (image) or imageUrl is required')
      }
    }
  } catch {
    return badRequest('Invalid request body')
  }

  // Build the image payload for the VLM. Prefer base64 for privacy + reliability.
  let visionUrl: string
  let mimeHint = 'image/jpeg'
  if (imageForm) {
    const file = imageForm.get('file')
    if (file && file instanceof File) {
      // ~10MB limit
      if (file.size > 10 * 1024 * 1024) {
        return badRequest('Image too large (max 10MB)')
      }
      const buf = Buffer.from(await file.arrayBuffer())
      const b64 = buf.toString('base64')
      const type = file.type || 'image/jpeg'
      mimeHint = type
      visionUrl = `data:${type};base64,${b64}`
    } else if (imageUrl) {
      visionUrl = imageUrl
    } else {
      return badRequest('file (image) or imageUrl is required')
    }
  } else {
    visionUrl = imageUrl as string
  }

  // Audit log the OCR call BEFORE invoking AI (so we have a record even if the call fails)
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'AI_PRESCRIPTION_OCR',
      resourceType: 'Prescription',
      metadata: JSON.stringify({
        source: imageForm ? 'upload' : 'url',
        mime: mimeHint,
        imageUrl: imageUrl ? String(imageUrl).slice(0, 200) : null,
      }),
    },
  })

  try {
    const ZAI = (await import('z-ai-web-dev-sdk')).default
    const zai = await ZAI.create()
    const completion = await zai.chat.completions.createVision({
      model: 'glm-4.5v',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: SYSTEM_PROMPT },
            { type: 'image_url', image_url: { url: visionUrl } },
          ],
        },
      ],
      thinking: { type: 'disabled' },
    })
    const content = completion?.choices?.[0]?.message?.content || ''
    const rawText = typeof content === 'string' ? content : JSON.stringify(content)
    const { extracted } = safeParseExtracted(rawText)

    return ok({ extracted, rawText, warning: SAFETY_WARNING })
  } catch (e: any) {
    console.error('[ai/prescription-ocr] VLM error:', e)
    return ok({
      extracted: {
        doctorName: null, doctorRegNumber: null, doctorQualifications: null,
        patientName: null, patientAge: null, patientWeight: null,
        issuedAt: null, diagnosis: null, notes: null, medicines: [],
      },
      rawText: '',
      warning: SAFETY_WARNING,
      error: e?.message || 'AI OCR failed. Please enter the prescription manually.',
    })
  }
}

export const POST = withObservability(
  { name: 'ai.prescription-ocr' },
  withRateLimit({ limit: 10, windowSec: 60, name: 'ai-prescription-ocr', message: 'Too many OCR requests. Please slow down.' }, prescriptionOcrHandler),
)
