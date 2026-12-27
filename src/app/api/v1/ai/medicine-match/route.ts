import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getOrSetCache } from '@/lib/redis'
import { ok, badRequest, sessionGate } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseBody, scalarSchema } from '@/lib/validation'
import { NextResponse } from 'next/server'
import { guardAiRequest, aiFailureBody, parseProviderJson, medicineMatchSchema, needsHumanReview, enqueueAiReview } from '@/lib/ai-guard'
import { filterMedicineMatches } from '@/lib/ai-safety'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const medicineMatchHandlerBodySchema = z.object({
  query: scalarSchema.nullable().optional(),
})


export const runtime = 'nodejs'

const SYSTEM_PROMPT = `You are a medicine entity matching assistant for an Indian healthcare platform called Swasth.
You are given a free-text user query (often in Hindi, Hinglish, or with brand/salt/typo names) and a catalogue of medicines (id, brand name, generic name, composition, manufacturer, strength, form).

Your job: pick up to 3 best-matching medicines from the catalogue and return them with a confidence score.

Return ONLY a JSON object (no markdown, no prose) with this exact schema:
{
  "matches": [
    {
      "medicineId": string,        // exact id from the catalogue
      "confidence": number,        // 0..1 (1 = exact brand match, 0.5 = generic/composition match, <0.4 = weak)
      "reason": string             // short human-readable reason in English
    }
  ]
}

Rules:
- Return at most 3 matches, sorted by confidence descending.
- If nothing matches well (best confidence < 0.3), return matches: [].
- Map brand aliases: "Crocin" â†’ Paracetamol/IPA brands; "Tylenol" â†’ Paracetamol; "Saridon" â†’ combination analgesic; "Calpol" â†’ Paracetamol; "Disprin" â†’ Aspirin; etc.
- Honor Hindi/Hinglish for SPECIFIC named medicines only: "Paracetamol ki dawai" -> Paracetamol brands.
- CLASS / SYMPTOM QUERIES ("BP ki medicine", "sugar ki tablet", "pet dard ki dawai", "bukhar ki dawai", any condition without a named medicine): you must NEVER recommend a prescription medicine (catalogue rx=true, or schedule H/H1/X). Return matches: [] for such queries unless a proven OTC (rx=false and schedule OTC) medicine genuinely matches; choosing treatment for a condition is a doctor/pharmacist decision, not yours. The server also filters prescription medicines out of class-query results.
- Never suggest dosage, duration, or that the patient should take a medicine. You only identify catalogue entries the user named.
- Do NOT invent medicine ids â€” only use ids present in the catalogue.
- Output JSON only.`

interface Match {
  medicineId: string
  name: string
  genericName: string | null
  confidence: number
  reason: string
  prescriptionRequired: boolean
  scheduleClass: string
}

interface MedicineRow {
  id: string
  name: string
  genericName: string | null
  composition: string | null
  manufacturer: string | null
  strength: string | null
  form: string | null
  category: string | null
  prescriptionRequired: boolean
  schedule: string | null
}

async function medicineMatchHandler(req: NextRequest) {
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session

  // Query text can reveal a condition: patients need AI_PROCESSING consent.
  // Resolve patientId from DB: a patient-role session missing the claim
  // must not fall through to 'staff-care' and skip AI consent.
  const resolvedPatientId = session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    || null
  const isPatientCaller = Boolean(resolvedPatientId) || ['PATIENT', 'FAMILY_MEMBER'].includes(session.role)
  const guard = await guardAiRequest({
    feature: 'medicine-match', userId: session.userId,
    patientId: resolvedPatientId,
    phiConsent: isPatientCaller ? 'patient' : 'staff-care',
  })
  if (!guard.ok) return NextResponse.json(aiFailureBody(guard), { status: guard.status })

  const parsedBody = await parseBody(req, medicineMatchHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const query: string = String(body?.query || '').trim()
  if (!query) return badRequest('query required')
  if (query.length > 200) return badRequest('query too long (max 200 chars)')

  // Fetch the medicine catalogue (server-side only â€” used as LLM context).
  // Limit to a reasonable cap to keep token usage under control.
  const medicines: MedicineRow[] = await getOrSetCache('ai:medicine_catalog_v2_500', async () => {
    return await db.medicine.findMany({
      select: {
        id: true, name: true, genericName: true, composition: true,
        manufacturer: true, strength: true, form: true, category: true,
        prescriptionRequired: true, schedule: true,
      },
      take: 500,
      orderBy: { name: 'asc' },
    })
  }, 86400)

  // Compact catalogue for the LLM
  const catalogue = medicines.map((m) => ({
    id: m.id,
    name: m.name,
    generic: m.genericName,
    composition: m.composition,
    manufacturer: m.manufacturer,
    strength: m.strength,
    form: m.form,
    category: m.category,
    rx: m.prescriptionRequired,
    schedule: m.schedule,
  }))

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'AI_MEDICINE_MATCH',
      resourceType: 'Medicine',
      metadata: JSON.stringify({ queryLength: query.length, catalogueSize: catalogue.length, promptVersion: guard.promptVersion, estimatedCostPaise: guard.estimatedCostPaise }),
    },
  })

  try {
    const { getZaiClient } = await import('@/lib/ai-client')
    const zai = await getZaiClient()
    const completion = await zai.chat.completions.create({
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: `User query: "${query}"\n\nMedicine catalogue (JSON):\n${JSON.stringify(catalogue)}`,
        },
      ],
      thinking: { type: 'disabled' },
    })
    const rawText = completion?.choices?.[0]?.message?.content || ''
    const validated = parseProviderJson(rawText, medicineMatchSchema)
    if (!validated.ok) {
      return ok({ matches: [], errorCode: 'AI_OUTPUT_INVALID', fallback: 'Search medicines by name.', meta: { promptVersion: guard.promptVersion } })
    }
    const parsed = validated.data.matches

    // Enrich from our DB (never trust LLM for display strings) AND apply
    // the server-side class-query filter: prescription medicines are
    // removed from class/symptom results even if the provider proposed
    // them; prescriptionRequired is surfaced on every match.
    const filtered = filterMedicineMatches(parsed, medicines, query)
    const matches: Match[] = filtered.matches

    const topConfidence = matches[0]?.confidence ?? 0
    const needsReview = matches.length > 0 && needsHumanReview(topConfidence)
    let reviewQueued = false
    if (needsReview) {
      const review = await enqueueAiReview({
        feature: 'medicine-match', userId: session.userId, patientId: resolvedPatientId,
        confidence: topConfidence, summary: 'Low-confidence medicine match',
        payload: { medicineIds: matches.map((m) => m.medicineId) },
      })
      reviewQueued = review.queued
    }
    return ok({
      matches, confidence: topConfidence, needsReview, reviewQueued,
      classQuery: filtered.classQuery,
      ...(filtered.needsDoctorReferral
        ? {
            needsDoctorReferral: true,
            referral: 'doctor-or-pharmacist',
            referralMessage: 'For this condition, please consult a doctor or pharmacist — prescription medicines are not recommended here.',
          }
        : {}),
      ...(needsReview ? { errorCode: 'AI_LOW_CONFIDENCE', fallback: 'Confirm the exact medicine name with the pharmacist.' } : {}),
      meta: { promptVersion: guard.promptVersion, quotaRemaining: guard.quotaRemaining },
    })
  } catch (e: any) {
    log.error({ msg: '[ai/medicine-match] LLM error:', err: e })
    return ok({ matches: [], errorCode: 'AI_PROVIDER_ERROR', fallback: 'Search medicines by name.' })
  }
}

export const POST = withObservability(
  { name: 'ai.medicine-match' },
  withRateLimit({ limit: 10, windowSec: 60, name: 'ai-medicine-match', message: 'Too many AI requests. Please slow down.' }, medicineMatchHandler),
)

