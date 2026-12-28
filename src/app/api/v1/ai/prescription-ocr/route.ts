import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, roleGate } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseBody, validateInput } from '@/lib/validation'
import { NextResponse } from 'next/server'
import { guardAiRequest, aiFailureBody, parseProviderJson, ocrOutputSchema, ocrConfidence, needsHumanReview, enqueueAiReview } from '@/lib/ai-guard'
import { validateAndSanitiseUpload, IMAGE_UPLOAD_KINDS } from '@/lib/upload-validation'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const prescriptionOcrHandlerBodySchema = z.object({
  imageUrl: z.string().max(15000000).nullable().optional(),
})

const prescriptionOcrFormSchema = z.object({
  file: z.instanceof(File).optional(),
  imageUrl: z.string().max(15000000).optional(),
})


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
  "confidence": number,            // 0..1 your extraction confidence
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

async function prescriptionOcrHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'FAMILY_MEMBER', 'PHARMACIST', 'PHARMACY_ADMIN', 'DOCTOR', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  // AI guard: quota/cost/DPA + DPDP AI-processing consent for patients.
  // Staff OCR a prescription already routed to them (care delivery).
  const isPatientCaller = ['PATIENT', 'FAMILY_MEMBER'].includes(session.role)
  const guard = await guardAiRequest({
    feature: 'prescription-ocr', userId: session.userId,
    patientId: session.patientId ?? null,
    phiConsent: isPatientCaller ? 'patient' : 'staff-care',
  })
  if (!guard.ok) return NextResponse.json(aiFailureBody(guard), { status: guard.status })

  let imageForm: FormData | null = null
  let imageUrl: string | null = null
  const contentType = req.headers.get('content-type') || ''

  try {
    if (contentType.includes('multipart/form-data')) {
      imageForm = await req.formData()
      const parsedForm = validateInput(prescriptionOcrFormSchema, {
        file: imageForm.get('file') ?? undefined,
        imageUrl: imageForm.get('imageUrl') ?? undefined,
      })
      if (!parsedForm.ok) return parsedForm.response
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
      const parsedBody = await parseBody(req, prescriptionOcrHandlerBodySchema)
      if (!parsedBody.ok) return parsedBody.response
      const body = parsedBody.data as any
      if (body?.imageUrl) {
        imageUrl = String(body.imageUrl)
      } else {
        return badRequest('file (image) or imageUrl is required')
      }
    }
  } catch {
    return badRequest('Invalid request body')
  }

  // SSRF/leak guard: arbitrary http(s) imageUrl is never forwarded to the
  // vision provider (it would fetch attacker/private URLs server-side).
  // Only inline data:image payloads or a direct file upload are accepted.
  if (imageUrl && !/^data:image\/(png|jpe?g|webp);base64,/.test(imageUrl)) {
    return badRequest('imageUrl must be an inline data:image payload; upload the file instead')
  }

  // Build the image payload for the VLM. Prefer base64 for privacy + reliability.
  // Shared validator (audit item 19) on BOTH paths: magic-byte sniff +
  // sharp decode + EXIF/GPS strip, so photo metadata never reaches the
  // vision provider and a renamed non-image is rejected here, not by it.
  let visionUrl: string
  let mimeHint = 'image/jpeg'
  const ocrFile = imageForm?.get('file')
  if (ocrFile && ocrFile instanceof File) {
    if (ocrFile.size > 10 * 1024 * 1024) {
      return badRequest('Image too large (max 10MB)')
    }
    const validated = await validateAndSanitiseUpload({
      buffer: Buffer.from(await ocrFile.arrayBuffer()),
      fileName: ocrFile.name,
      declaredContentType: ocrFile.type,
      maxBytes: 10 * 1024 * 1024,
      allowed: IMAGE_UPLOAD_KINDS,
    })
    if (!validated.ok) return badRequest(validated.error)
    mimeHint = validated.upload.contentType
    visionUrl = `data:${mimeHint};base64,${validated.upload.body.toString('base64')}`
  } else if (imageUrl) {
    const match = /^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(imageUrl)
    if (!match) return badRequest('imageUrl must be an inline data:image payload; upload the file instead')
    const validated = await validateAndSanitiseUpload({
      buffer: Buffer.from(match[2], 'base64'),
      declaredContentType: match[1],
      maxBytes: 10 * 1024 * 1024,
      allowed: IMAGE_UPLOAD_KINDS,
    })
    if (!validated.ok) return badRequest(validated.error)
    mimeHint = validated.upload.contentType
    visionUrl = `data:${mimeHint};base64,${validated.upload.body.toString('base64')}`
  } else {
    return badRequest('file (image) or imageUrl is required')
  }

  // Audit log the OCR call BEFORE invoking AI (so we have a record even if the call fails)
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'AI_PRESCRIPTION_OCR',
      resourceType: 'Prescription',
      metadata: JSON.stringify({
        promptVersion: guard.promptVersion, estimatedCostPaise: guard.estimatedCostPaise,
        source: imageForm ? 'upload' : 'url',
        mime: mimeHint,
        imageUrl: imageUrl ? 'data:image (inline, not logged)' : null,
      }),
    },
  })

  try {
    const { getZaiClient } = await import('@/lib/ai-client')
    const zai = await getZaiClient()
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
    // Strict schema validation — invalid provider output is never coerced.
    const parsed = parseProviderJson(rawText, ocrOutputSchema)
    if (!parsed.ok) {
      const review = await enqueueAiReview({
        feature: 'prescription-ocr', userId: session.userId, patientId: session.patientId ?? null,
        confidence: 0, summary: 'OCR output failed schema validation', payload: { rawLength: rawText.length },
      })
      return ok({
        extracted: { doctorName: null, doctorRegNumber: null, doctorQualifications: null, patientName: null, patientAge: null, patientWeight: null, issuedAt: null, diagnosis: null, notes: null, medicines: [] },
        rawText: '', warning: SAFETY_WARNING, errorCode: 'AI_OUTPUT_INVALID',
        fallback: 'Enter the prescription medicines manually.', needsReview: true, reviewQueued: review.queued,
        meta: { promptVersion: guard.promptVersion, quotaRemaining: guard.quotaRemaining },
      })
    }
    const { confidence: _c, ...extracted } = parsed.data
    const confidence = ocrConfidence(parsed.data)
    const needsReview = needsHumanReview(confidence)
    let reviewQueued = false
    if (needsReview) {
      const review = await enqueueAiReview({
        feature: 'prescription-ocr', userId: session.userId, patientId: session.patientId ?? null,
        confidence, summary: `Low-confidence OCR (${extracted.medicines.length} medicines)`,
        payload: { medicineNames: extracted.medicines.map((m) => m.medicineName) },
      })
      reviewQueued = review.queued
    }
    return ok({
      extracted, rawText, warning: SAFETY_WARNING, confidence, needsReview, reviewQueued,
      ...(needsReview ? { errorCode: 'AI_LOW_CONFIDENCE', fallback: 'Please verify each medicine carefully before ordering.' } : {}),
      meta: { promptVersion: guard.promptVersion, quotaRemaining: guard.quotaRemaining },
    })
  } catch (e: any) {
    log.error({ msg: '[ai/prescription-ocr] VLM error:', err: e })
    return ok({
      extracted: {
        doctorName: null, doctorRegNumber: null, doctorQualifications: null,
        patientName: null, patientAge: null, patientWeight: null,
        issuedAt: null, diagnosis: null, notes: null, medicines: [],
      },
      rawText: '',
      warning: SAFETY_WARNING,
      errorCode: 'AI_PROVIDER_ERROR', fallback: 'Enter the prescription medicines manually.',
      error: 'AI OCR failed. Please enter the prescription manually.',
    })
  }
}

export const POST = withObservability(
  { name: 'ai.prescription-ocr' },
  withRateLimit({ limit: 10, windowSec: 60, name: 'ai-prescription-ocr', message: 'Too many OCR requests. Please slow down.' }, prescriptionOcrHandler),
)
