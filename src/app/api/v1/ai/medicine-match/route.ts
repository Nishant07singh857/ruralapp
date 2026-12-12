import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getOrSetCache } from '@/lib/redis'
import { ok, badRequest, requireSession } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'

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
- Honor Hindi/Hinglish: "Paracetamol ki dawai" â†’ any Paracetamol brand; "BP ki medicine" â†’ anti-hypertensive class; "sugar ki medicine" â†’ anti-diabetic class. When query is a class (not a specific medicine), pick 3 popular medicines from that class.
- "BP ki medicine" / "sugar ki tablet" / "pet dard ki dawai" â†’ choose 3 common medicines from that therapeutic class.
- Do NOT invent medicine ids â€” only use ids present in the catalogue.
- Output JSON only.`

interface Match {
  medicineId: string
  name: string
  genericName: string | null
  confidence: number
  reason: string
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
}

function safeParseMatches(raw: string): Array<{ medicineId: string; confidence: number; reason: string }> {
  let cleaned = String(raw || '').trim()
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  }
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first >= 0 && last > first) cleaned = cleaned.slice(first, last + 1)
  try {
    const parsed = JSON.parse(cleaned)
    if (Array.isArray(parsed?.matches)) {
      return parsed.matches
        .map((m: any) => ({
          medicineId: String(m?.medicineId ?? ''),
          confidence: typeof m?.confidence === 'number' ? Math.max(0, Math.min(1, m.confidence)) : 0,
          reason: String(m?.reason ?? ''),
        }))
        .filter((m: any) => m.medicineId)
    }
  } catch {}
  return []
}

export async function medicineMatchHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const query: string = String(body?.query || '').trim()
  if (!query) return badRequest('query required')
  if (query.length > 200) return badRequest('query too long (max 200 chars)')

  // Fetch the medicine catalogue (server-side only â€” used as LLM context).
  // Limit to a reasonable cap to keep token usage under control.
  const medicines: MedicineRow[] = await getOrSetCache('ai:medicine_catalog_500', async () => {
    return await db.medicine.findMany({
      select: {
        id: true, name: true, genericName: true, composition: true,
        manufacturer: true, strength: true, form: true, category: true,
        prescriptionRequired: true,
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
  }))

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'AI_MEDICINE_MATCH',
      resourceType: 'Medicine',
      metadata: JSON.stringify({ query, catalogueSize: catalogue.length }),
    },
  })

  try {
    const ZAI = (await import('z-ai-web-dev-sdk')).default
    const zai = await ZAI.create()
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
    const parsed = safeParseMatches(rawText)

    // Enrich with name/genericName from our DB (never trust LLM for display strings)
    const byId = new Map(medicines.map((m) => [m.id, m]))
    const matches: Match[] = parsed
      .map((p) => {
        const med = byId.get(p.medicineId)
        if (!med) return null
        return {
          medicineId: med.id,
          name: med.name,
          genericName: med.genericName,
          confidence: p.confidence,
          reason: p.reason,
        }
      })
      .filter((x): x is Match => x !== null)
      .slice(0, 3)

    return ok({ matches })
  } catch (e: any) {
    console.error('[ai/medicine-match] LLM error:', e)
    return ok({ matches: [], error: e?.message || 'AI match failed' })
  }
}

export const POST = withObservability(
  { name: 'ai.medicine-match' },
  withRateLimit({ limit: 10, windowSec: 60, name: 'ai-medicine-match', message: 'Too many AI requests. Please slow down.' }, medicineMatchHandler),
)

