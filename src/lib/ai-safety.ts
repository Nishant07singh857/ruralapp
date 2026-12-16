// AI safety helpers for support chat + medicine-match (report §9 items
// 7 and 12). Pure functions, no DB/provider import (unit-testable).
//
// Item 7: client-supplied chat history is untrusted. Only `user` messages
// may reach the provider — client `assistant`/`system`/`tool` messages are
// stripped (prompt-injection via a forged assistant turn), counts and
// lengths are capped, and the patient context sent to the external AI is
// minimised to order/request STATUS only (no medicine names, pharmacy
// names, totals or addresses).
//
// Item 12: medicine-match must never RECOMMEND prescription medicines for
// a class/symptom query ("BP ki medicine", "sugar ki tablet"). The prompt
// says so AND this server-side filter enforces it: for class queries any
// match that is not proven OTC (prescriptionRequired, or schedule class
// other than proven OTC — unknown schedule included) is dropped, and the
// response carries prescriptionRequired + a doctor/pharmacist referral.

import { classifySchedule, type ScheduleClass } from './schedule-gate'

// --- Support chat message sanitisation -------------------------------------

export interface ClientChatMessage {
  role?: unknown
  content?: unknown
}

export const SUPPORT_CHAT_MAX_MESSAGES = 12
export const SUPPORT_CHAT_MAX_CHARS_PER_MESSAGE = 2000
export const SUPPORT_CHAT_MAX_TOTAL_CHARS = 8000

export interface SanitisedChat {
  ok: boolean
  /** User-role messages only, oldest first, capped. */
  messages: { role: 'user'; content: string }[]
  /** How many client assistant/system/other messages were stripped. */
  stripped: number
  error?: string
}

export function sanitiseClientChatMessages(input: unknown): SanitisedChat {
  if (!Array.isArray(input) || input.length === 0) {
    return { ok: false, messages: [], stripped: 0, error: 'messages required' }
  }
  let stripped = 0
  const userMessages: { role: 'user'; content: string }[] = []
  for (const raw of input as ClientChatMessage[]) {
    if (!raw || typeof raw !== 'object') { stripped++; continue }
    // Only genuine user turns survive. A client claiming the assistant
    // (or system) already said something is prompt injection — strip it.
    if (raw.role !== 'user') { stripped++; continue }
    const content = typeof raw.content === 'string' ? raw.content.trim() : ''
    if (!content) { stripped++; continue }
    userMessages.push({ role: 'user', content: content.slice(0, SUPPORT_CHAT_MAX_CHARS_PER_MESSAGE) })
  }
  if (!userMessages.length) {
    return { ok: false, messages: [], stripped, error: 'a user message is required' }
  }
  // Keep the most recent turns within message + total-char caps.
  const kept: { role: 'user'; content: string }[] = []
  let total = 0
  for (let i = userMessages.length - 1; i >= 0 && kept.length < SUPPORT_CHAT_MAX_MESSAGES; i--) {
    const m = userMessages[i]
    if (total + m.content.length > SUPPORT_CHAT_MAX_TOTAL_CHARS && kept.length > 0) break
    kept.unshift(m)
    total += m.content.length
  }
  return { ok: true, messages: kept, stripped }
}

// --- Minimised support context ----------------------------------------------

export interface MinimisedOrder {
  status: string
  fulfilmentType?: string | null
  deliveryStatus?: string | null
  etaMinutes?: number | null
}

export interface MinimisedRequest {
  status: string
  responseCount: number
}

/**
 * Status-only context for the external AI. Deliberately excludes order
 * codes, medicine names/quantities, pharmacy names, amounts and any
 * address — the model can answer "where is my order" from status + ETA
 * without receiving the patient's medication list.
 */
export function minimisedSupportContext(
  orders: MinimisedOrder[],
  requests: MinimisedRequest[],
): string {
  const lines: string[] = ['Patient context (status only, minimised):']
  if (!orders.length) lines.push('- No recent orders.')
  orders.slice(0, 3).forEach((o, i) => {
    lines.push(
      `- Recent order ${i + 1}: status=${o.status}, fulfilment=${o.fulfilmentType ?? 'N/A'}, ` +
      `delivery_status=${o.deliveryStatus ?? 'N/A'}, eta=${o.etaMinutes ?? 'N/A'} min`,
    )
  })
  if (!requests.length) lines.push('- No active medicine requests.')
  requests.slice(0, 3).forEach((r, i) => {
    lines.push(`- Medicine request ${i + 1}: status=${r.status}, pharmacy_responses=${r.responseCount}`)
  })
  lines.push('Medicine names and amounts are intentionally not shared with you; do not ask the patient to paste prescriptions, reports or ID numbers here.')
  return lines.join('\n')
}

/** Production AI must have a confirmed DPA + named provider (fail closed). */
export function aiProviderConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV !== 'production') return true
  return env.AI_PROVIDER_DPA_CONFIRMED === 'true' && Boolean(env.AI_PROVIDER_NAME?.trim())
}

// --- Medicine-match class-query safety --------------------------------------

export interface MatchableMedicine {
  id: string
  name: string
  genericName: string | null
  composition?: string | null
  category?: string | null
  prescriptionRequired: boolean
  schedule?: string | null
}

const CLASS_TERMS = [
  // English class / condition terms
  'bp', 'blood pressure', 'hypertension', 'antihypertensive', 'sugar', 'diabetes',
  'diabetic', 'antidiabetic', 'thyroid', 'cholesterol', 'asthma', 'allergy',
  'antibiotic', 'infection', 'fever', 'pain', 'acidity', 'gas', 'cough', 'cold',
  'vomiting', 'diarrhoea', 'diarrhea', 'constipation', 'weakness', 'vitamin',
  'depression', 'anxiety', 'sleep', 'skin', 'eye', 'ear', 'joint', 'back pain',
  'headache', 'migraine', 'period', 'pregnancy', 'weight', 'hair',
  // Hinglish / Hindi (roman + Devanagari)
  'bukhar', 'dard', 'khansi', 'sardi', 'pet dard', 'sir dard', 'ulti', 'dast',
  'kabz', 'kamzori', 'sugar ki', 'bp ki', 'bp ki dawai', 'बीपी', 'शुगर', 'बुखार',
  'दर्द', 'खांसी', 'सर्दी', 'पेट दर्द', 'सिर दर्द', 'उल्टी', 'दस्त', 'थायरॉइड',
]

const GENERIC_ASK_TERMS = [
  'medicine', 'medicines', 'dawai', 'dawa', 'tablet', 'goli', 'दवाई', 'दवा', 'गोली',
  'for', 'ke liye', 'ki', 'ka', 'के लिए',
]

function normaliseQuery(query: string): string {
  return ` ${query.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').replace(/\s+/g, ' ').trim()} `
}

/**
 * True when the query asks for a therapeutic class / symptom remedy
 * rather than naming a specific medicine. A query naming a catalogue
 * medicine (brand or generic, exact token phrase) is a specific lookup —
 * identification is allowed, with prescriptionRequired surfaced.
 * Anything else that reads as "medicine for X" is treated as a class
 * query (fail-safe: the Rx filter then applies).
 */
export function isClassMedicineQuery(query: string, catalogue: MatchableMedicine[]): boolean {
  const q = normaliseQuery(query)
  if (!q.trim()) return true
  for (const med of catalogue) {
    for (const candidate of [med.name, med.genericName]) {
      if (!candidate) continue
      const phrase = normaliseQuery(candidate).trim()
      // Brand names often carry strength ("Telma 40"); also try the
      // alphabetic head token phrase ("telma").
      const head = phrase.split(' ').filter((t) => /[a-z\u0900-\u097f]/.test(t)).join(' ')
      if (phrase.length >= 4 && q.includes(` ${phrase} `)) return false
      if (head.length >= 4 && q.includes(` ${head} `)) return false
    }
  }
  if (CLASS_TERMS.some((term) => q.includes(` ${term} `) || q.includes(` ${term}`))) return true
  // "something ki dawai" / "medicine for something" with no named medicine.
  const hasGenericAsk = GENERIC_ASK_TERMS.some((term) => q.includes(` ${term} `))
  return hasGenericAsk
}

export interface SafeMedicineMatch {
  medicineId: string
  name: string
  genericName: string | null
  confidence: number
  reason: string
  /** Always surfaced so the UI can show the Rx warning. */
  prescriptionRequired: boolean
  scheduleClass: ScheduleClass
}

export interface FilteredMatches {
  matches: SafeMedicineMatch[]
  classQuery: boolean
  /** Rx matches removed by the server-side class-query filter. */
  removedPrescriptionMatches: number
  /** True when the patient must be routed to a doctor/pharmacist. */
  needsDoctorReferral: boolean
}

/**
 * Server-side enforcement over provider-proposed matches. For class
 * queries, only proven-OTC medicines may be returned; every other match
 * (Rx-required, H/H1/X, unknown schedule) is dropped and counted.
 */
export function filterMedicineMatches(
  proposed: { medicineId: string; confidence: number; reason: string }[],
  catalogue: MatchableMedicine[],
  query: string,
): FilteredMatches {
  const classQuery = isClassMedicineQuery(query, catalogue)
  const byId = new Map(catalogue.map((m) => [m.id, m]))
  const matches: SafeMedicineMatch[] = []
  let removed = 0
  for (const p of proposed) {
    const med = byId.get(p.medicineId)
    if (!med) continue
    const scheduleClass = classifySchedule(med)
    const prescriptionRequired = med.prescriptionRequired === true || scheduleClass !== 'OTC'
    if (classQuery && prescriptionRequired) {
      removed++
      continue
    }
    matches.push({
      medicineId: med.id,
      name: med.name,
      genericName: med.genericName,
      confidence: p.confidence,
      reason: p.reason,
      prescriptionRequired,
      scheduleClass,
    })
    if (matches.length >= 3) break
  }
  return {
    matches,
    classQuery,
    removedPrescriptionMatches: removed,
    needsDoctorReferral: classQuery && (removed > 0 || matches.length === 0),
  }
}
