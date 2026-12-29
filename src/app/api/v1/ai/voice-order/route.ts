import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, sessionGate } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { validateInput } from '@/lib/validation'
import { NextResponse } from 'next/server'
import { guardAiRequest, aiFailureBody, parseProviderJson, voiceIntentSchema, needsHumanReview, enqueueAiReview } from '@/lib/ai-guard'
import { validateAndSanitiseUpload, AUDIO_UPLOAD_KINDS } from '@/lib/upload-validation'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'

// Input validation (zod): the multipart `audio` field must be a file.
const voiceOrderFormSchema = z.object({
  audio: z.instanceof(File, { message: 'audio file required (formData field "audio")' }),
})

type Intent = 'find_medicine' | 'track_order' | 'book_appointment' | 'upload_prescription' | 'other'

interface VoiceEntities {
  medicineName?: string | null
  orderCode?: string | null
  doctorName?: string | null
  specialty?: string | null
  query?: string | null
}

interface VoiceResult {
  transcription: string
  intent: Intent
  entities: VoiceEntities
  suggestedAction: { view: string; params?: Record<string, string> } | null
  response: string
}

const INTENT_PROMPT = `You are a voice-order intent recognition assistant for an Indian rural healthcare app called Swasth.
A user has spoken a sentence in Hindi, English, or Hinglish (Roman Hindi). Your job:
1. Identify the user's intent.
2. Extract relevant entities.
3. Suggest the next screen they should see.
4. Generate a friendly, short (1-3 sentence) reply in the SAME language the user spoke (Hindi → Hindi/Devanagari or Hinglish; English → English).

Intents (pick exactly one):
- "find_medicine"     — user wants to find / buy / search a medicine. Extract: medicineName (string|null).
- "track_order"       — user wants to know order status. Extract: orderCode (string|null) if mentioned.
- "book_appointment"  — user wants to book / see a doctor. Extract: doctorName (string|null), specialty (string|null).
- "upload_prescription" — user wants to upload / scan a prescription.
- "other"             — none of the above. Extract: query (string|null) with a paraphrased version of what they said.

Return ONLY a JSON object (no markdown, no prose) with this exact schema:
{
  "intent": "find_medicine" | "track_order" | "book_appointment" | "upload_prescription" | "other",
  "entities": { "medicineName": ..., "orderCode": ..., "doctorName": ..., "specialty": ..., "query": ... },
  "suggestedView": "find-medicine" | "orders" | "doctors" | "prescriptions" | "home",
  "suggestedParams": { "medicineName": "...", "doctorName": "...", "specialty": "..." },
  "response": "short friendly reply in user's language",
  "confidence": number
}

Rules:
- Only include the entity fields that apply; null-out the rest. Always include all 5 keys in "entities" (use null when N/A).
- For "find_medicine" with a class query like "BP ki medicine" or "sugar ki dawai", set medicineName to the literal class phrase (e.g. "BP medicine") so the search can show relevant results.
- For "track_order" without an explicit order code, set suggestedView to "orders" (the list page).
- For "book_appointment", suggestedView = "doctors".
- For "upload_prescription", suggestedView = "prescriptions".
- The "response" field MUST be in the user's language and may include a kind next-step nudge, but NEVER prescribe or diagnose. If user mentions an emergency (chest pain, severe bleeding, unconscious), respond with: "Please call 112 immediately. This is not for emergencies."
- Output JSON only. No \`\`\`json fences. No prose.`

function buildResult(parsed: any, transcription: string): VoiceResult {
  const intent: Intent = (['find_medicine', 'track_order', 'book_appointment', 'upload_prescription', 'other'] as const)
    .includes(parsed?.intent) ? parsed.intent : 'other'
  const e = parsed?.entities || {}
  const entities: VoiceEntities = {
    medicineName: e.medicineName ?? null,
    orderCode: e.orderCode ?? null,
    doctorName: e.doctorName ?? null,
    specialty: e.specialty ?? null,
    query: e.query ?? null,
  }
  let view: string | null = null
  const params: Record<string, string> = {}
  if (parsed?.suggestedView) view = String(parsed.suggestedView)
  // Default mapping if missing
  if (!view) {
    switch (intent) {
      case 'find_medicine': view = 'find-medicine'; break
      case 'track_order': view = 'orders'; break
      case 'book_appointment': view = 'doctors'; break
      case 'upload_prescription': view = 'prescriptions'; break
      default: view = null
    }
  }
  if (intent === 'find_medicine' && entities.medicineName) params.medicineName = String(entities.medicineName)
  if (intent === 'book_appointment') {
    if (entities.doctorName) params.doctorName = String(entities.doctorName)
    if (entities.specialty) params.specialty = String(entities.specialty)
  }
  if (parsed?.suggestedParams && typeof parsed.suggestedParams === 'object') {
    for (const [k, v] of Object.entries(parsed.suggestedParams)) {
      if (typeof v === 'string' && v) params[k] = v
    }
  }
  const response = String(parsed?.response || '').trim() ||
    (intent === 'find_medicine' ? 'Theek hai, aapki dawai dhoondhta hoon.' :
     intent === 'track_order' ? 'Aapke order ki status dekhte hain.' :
     intent === 'book_appointment' ? 'Doctor se appointment book karte hain.' :
     intent === 'upload_prescription' ? 'Prescription upload karne mein madad karta hoon.' :
     'Maaf kijiye, samajh nahi aaya. Kripya phir se boliye.')

  return {
    transcription,
    intent,
    entities,
    suggestedAction: view ? { view, params: Object.keys(params).length ? params : undefined } : null,
    response,
  }
}

async function voiceOrderHandler(req: NextRequest) {
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session

  // Voice may contain health details: patients need AI_PROCESSING consent.
  // Resolve patientId from DB: a patient-role session missing the claim
  // must not fall through to 'staff-care' and skip AI consent.
  const resolvedPatientId = session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    || null
  const isPatientCaller = Boolean(resolvedPatientId) || ['PATIENT', 'FAMILY_MEMBER'].includes(session.role)
  const guard = await guardAiRequest({
    feature: 'voice-order', userId: session.userId,
    patientId: resolvedPatientId,
    phiConsent: isPatientCaller ? 'patient' : 'staff-care',
  })
  if (!guard.ok) return NextResponse.json(aiFailureBody(guard), { status: guard.status })

  let audioBuffer: Buffer | null = null
  let audioMime = 'audio/webm'
  try {
    const form = await req.formData()
    const parsedForm = validateInput(voiceOrderFormSchema, { audio: form.get('audio') })
    if (!parsedForm.ok) return parsedForm.response
    const file = form.get('audio')
    if (!file || !(file instanceof File)) return badRequest('audio file required (formData field "audio")')
    if (file.size > 10 * 1024 * 1024) return badRequest('Audio too large (max 10MB)')
    // Shared validator (audit item 19): audio magic-byte sniff; the
    // client-declared type is checked against the bytes, never trusted.
    const validated = await validateAndSanitiseUpload({
      buffer: Buffer.from(await file.arrayBuffer()),
      fileName: file.name,
      declaredContentType: file.type,
      maxBytes: 10 * 1024 * 1024,
      allowed: AUDIO_UPLOAD_KINDS,
    })
    if (!validated.ok) return badRequest('Unsupported audio. Record again or type your request.')
    audioBuffer = validated.upload.body
    audioMime = validated.upload.contentType
  } catch {
    return badRequest('Invalid formData. Send audio file under "audio" field.')
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'AI_VOICE_ORDER',
      resourceType: 'VoiceOrder',
      metadata: JSON.stringify({ mime: audioMime, sizeBytes: audioBuffer?.length || 0, promptVersion: guard.promptVersion, estimatedCostPaise: guard.estimatedCostPaise }),
    },
  })

  // 1. Transcribe with ASR
  let transcription = ''
  try {
    const { getZaiClient } = await import('@/lib/ai-client')
    const zai = await getZaiClient()
    const asrResp: any = await zai.audio.asr.create({
      file_base64: audioBuffer!.toString('base64'),
    })
    transcription = String(asrResp?.text || asrResp?.transcript || '').trim()
  } catch (e: any) {
    log.error({ msg: '[ai/voice-order] ASR error:', err: e })
    return ok({
      transcription: '',
      intent: 'other' as Intent,
      entities: { medicineName: null, orderCode: null, doctorName: null, specialty: null, query: null },
      suggestedAction: null,
      response: 'माफ़ कीजिए, ऑडियो सुनने में समस्या हुई। कृपया थोड़ी देर बाद कोशिश करें।',
      errorCode: 'AI_PROVIDER_ERROR', fallback: 'Type your request instead of speaking.',
    })
  }

  if (!transcription) {
    return ok({
      transcription: '',
      intent: 'other' as Intent,
      entities: { medicineName: null, orderCode: null, doctorName: null, specialty: null, query: null },
      suggestedAction: null,
      response: 'कुछ सुनाई नहीं दिया। कृपया माइक के पास बोलकर दोबारा कोशिश करें।',
    } as VoiceResult)
  }

  // 2. Identify intent with LLM
  try {
    const { getZaiClient } = await import('@/lib/ai-client')
    const zai = await getZaiClient()
    const completion = await zai.chat.completions.create({
      messages: [
        { role: 'system', content: INTENT_PROMPT },
        { role: 'user', content: `Transcription: "${transcription}"` },
      ],
      thinking: { type: 'disabled' },
    })
    const rawText = completion?.choices?.[0]?.message?.content || ''
    const validated = parseProviderJson(rawText, voiceIntentSchema)
    const parsed = validated.ok ? validated.data : null
    if (!parsed) {
      return ok({
        transcription,
        intent: 'other' as Intent,
        entities: { medicineName: null, orderCode: null, doctorName: null, specialty: null, query: transcription },
        suggestedAction: null,
        response: 'मैंने सुन लिया, पर आगे क्या करना है समझ नहीं आया। कृपया स्पष्ट बताएं।',
      } as VoiceResult)
    }
    const result = buildResult(parsed, transcription)
    const confidence = typeof parsed.confidence === 'number' ? parsed.confidence : (parsed.intent === 'other' ? 0.3 : 0.8)
    const needsReview = needsHumanReview(confidence)
    let reviewQueued = false
    if (needsReview) {
      const review = await enqueueAiReview({
        feature: 'voice-order', userId: session.userId, patientId: resolvedPatientId,
        confidence, summary: `Low-confidence voice intent: ${parsed.intent}`,
        payload: { intent: parsed.intent },
      })
      reviewQueued = review.queued
    }
    return ok({
      ...result, confidence, needsReview, reviewQueued,
      ...(needsReview ? { errorCode: 'AI_LOW_CONFIDENCE', fallback: 'Type your request instead of speaking.' } : {}),
      meta: { promptVersion: guard.promptVersion, quotaRemaining: guard.quotaRemaining },
    })
  } catch (e: any) {
    log.error({ msg: '[ai/voice-order] LLM error:', err: e })
    return ok({
      transcription,
      intent: 'other' as Intent,
      entities: { medicineName: null, orderCode: null, doctorName: null, specialty: null, query: transcription },
      suggestedAction: null,
      response: 'मैंने सुन लिया, पर आगे क्या करना है समझ नहीं आया। कृपया स्पष्ट बताएं।',
      errorCode: 'AI_PROVIDER_ERROR', fallback: 'Type your request instead of speaking.',
    })
  }
}

export const POST = withObservability(
  { name: 'ai.voice-order' },
  withRateLimit({ limit: 10, windowSec: 60, name: 'ai-voice-order', message: 'Too many voice requests. Please slow down.' }, voiceOrderHandler),
)
