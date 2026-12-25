// ASHA panel pure logic: danger-sign catalogue (plan §3, guideline-based),
// vital-sign range guards, offline danger evaluation, HBNC schedule.
// No I/O here — unit-tested in tests/unit/asha-panel.test.ts.
//
// Clinical honesty: these rules only decide "bhejo / nazar rakho / ghar
// dekhbhal" — never a diagnosis. The server danger-check is authoritative
// when reachable; the local evaluation is the offline fallback and the UI
// labels it as such. Checklist clinical validation is still pending.

import { memberKind, type AshaResult, type MemberKind } from './types'

export interface DangerSign {
  code: string
  /** i18n key suffix: asha.sign.<key> */
  key: string
}

// Maa (pregnancy) — koi ek bhi haan = LAAL (plan §3).
export const MOTHER_SIGNS: DangerSign[] = [
  { code: 'bleeding', key: 'bleeding' },
  { code: 'severe_headache', key: 'severeHeadache' },
  { code: 'blurred_vision', key: 'blurredVision' },
  { code: 'swelling_face_hands', key: 'swelling' },
  { code: 'fits', key: 'fits' },
  { code: 'high_fever', key: 'highFever' },
  { code: 'breathlessness', key: 'breathlessness' },
  { code: 'severe_pallor', key: 'severePallor' },
  { code: 'severe_abdominal_pain', key: 'severeAbdominalPain' },
  { code: 'reduced_baby_movement', key: 'reducedBabyMovement' },
  { code: 'water_leaking', key: 'waterLeaking' },
  { code: 'prolonged_labour', key: 'prolongedLabour' },
]

// Navjaat — koi ek bhi haan = LAAL (plan §3).
export const CHILD_SIGNS: DangerSign[] = [
  { code: 'not_feeding', key: 'notFeeding' },
  { code: 'fits', key: 'fits' },
  { code: 'fast_breathing', key: 'fastBreathing' },
  { code: 'chest_indrawing', key: 'chestIndrawing' },
  { code: 'body_too_cold_or_hot', key: 'bodyColdHot' },
  { code: 'lethargic', key: 'lethargic' },
  { code: 'yellow_palms_soles', key: 'yellowPalmsSoles' },
  { code: 'cord_red_pus', key: 'cordRedPus' },
]

// Baaki sadasya — aam khatra sanket.
export const OTHER_SIGNS: DangerSign[] = [
  { code: 'high_fever', key: 'highFever' },
  { code: 'breathlessness', key: 'breathlessness' },
  { code: 'fits', key: 'fits' },
  { code: 'bleeding', key: 'bleeding' },
  { code: 'severe_pain', key: 'severePain' },
  { code: 'unconscious', key: 'unconscious' },
]

export function signsForKind(kind: string | null | undefined): DangerSign[] {
  const k = memberKind(kind)
  if (k === 'MOTHER') return MOTHER_SIGNS
  if (k === 'CHILD') return CHILD_SIGNS
  return OTHER_SIGNS
}

export function signKeyForCode(code: string): string | null {
  for (const list of [MOTHER_SIGNS, CHILD_SIGNS, OTHER_SIGNS]) {
    const found = list.find((s) => s.code === code)
    if (found) return found.key
  }
  return null
}

export interface Vitals {
  systolic?: number | null
  diastolic?: number | null
  tempC?: number | null
  weightKg?: number | null
}

/**
 * Range guards — galat naap roke (BP 300 likha to roke, plan §4).
 * Returns the i18n key suffix of the first problem, or null when sane.
 * Empty fields are allowed (upkaran na ho to naap khali reh sakta hai).
 */
export function vitalsProblem(v: Vitals): 'bpInvalid' | 'tempInvalid' | 'weightInvalid' | null {
  const { systolic, diastolic, tempC, weightKg } = v
  if (systolic != null && (!Number.isFinite(systolic) || systolic < 60 || systolic > 260)) return 'bpInvalid'
  if (diastolic != null && (!Number.isFinite(diastolic) || diastolic < 30 || diastolic > 180)) return 'bpInvalid'
  if (systolic != null && diastolic != null && diastolic >= systolic) return 'bpInvalid'
  if (tempC != null && (!Number.isFinite(tempC) || tempC < 30 || tempC > 45)) return 'tempInvalid'
  if (weightKg != null && (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 300)) return 'weightInvalid'
  return null
}

export interface DangerEvaluation {
  result: AshaResult
  /** Sign codes / rule codes that fired, e.g. 'bleeding', 'bp_high'. */
  reasons: string[]
}

/**
 * Offline laal/peela/hara (plan §3): any danger sign, BP ≥140/90, tez
 * bukhaar, or navjaat wazan <1.8kg = RED; high-risk maa bina sanket ke =
 * YELLOW; warna GREEN. Server result wins when the API answers.
 */
export function evaluateDanger(input: {
  kind: string | null | undefined
  signs: string[]
  vitals?: Vitals
  highRisk?: boolean | null
}): DangerEvaluation {
  const reasons: string[] = [...(Array.isArray(input.signs) ? input.signs.filter(Boolean) : [])]
  const v = input.vitals ?? {}
  if ((v.systolic != null && v.systolic >= 140) || (v.diastolic != null && v.diastolic >= 90)) {
    reasons.push('bp_high')
  }
  if (v.tempC != null && v.tempC >= 39) reasons.push('temp_high')
  if (memberKind(input.kind) === 'CHILD' && v.weightKg != null && v.weightKg < 1.8) {
    reasons.push('weight_low')
  }
  if (reasons.length > 0) return { result: 'RED', reasons }
  if (input.highRisk) return { result: 'YELLOW', reasons: ['high_risk'] }
  return { result: 'GREEN', reasons: [] }
}

// --- HBNC schedule: din 3/7/14/21/28/42 (hospital delivery, plan §1) ---

export const HBNC_DAYS = [3, 7, 14, 21, 28, 42] as const

export type HbncState = 'done' | 'due' | 'upcoming'

export interface HbncSlot {
  day: number
  state: HbncState
  dueDate: string // ISO date
}

function startOfDay(d: Date): number {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x.getTime()
}

/**
 * A slot is done when a visit landed in its window [due-2d, next due).
 * Due = bachcha us din tak pahuncha par visit nahi hua. Upcoming = abhi
 * samay nahi aaya. Visit dates come from the real visit records only.
 */
export function hbncSchedule(
  dobIso: string | null | undefined,
  visitDatesIso: (string | null | undefined)[],
  now: Date = new Date(),
): HbncSlot[] {
  if (!dobIso) return HBNC_DAYS.map((day) => ({ day, state: 'upcoming' as const, dueDate: '' }))
  const dob = startOfDay(new Date(dobIso))
  if (!Number.isFinite(dob)) return HBNC_DAYS.map((day) => ({ day, state: 'upcoming' as const, dueDate: '' }))
  const visits = (Array.isArray(visitDatesIso) ? visitDatesIso : [])
    .map((v) => (v ? startOfDay(new Date(v)) : NaN))
    .filter((v) => Number.isFinite(v))
  const today = startOfDay(now)
  const DAY = 86_400_000
  return HBNC_DAYS.map((day, i) => {
    const due = dob + day * DAY
    const windowStart = due - 2 * DAY
    const windowEnd = i + 1 < HBNC_DAYS.length ? dob + HBNC_DAYS[i + 1] * DAY : due + 14 * DAY
    const done = visits.some((v) => v >= windowStart && v < windowEnd)
    const state: HbncState = done ? 'done' : today >= due ? 'due' : 'upcoming'
    return { day, state, dueDate: new Date(due).toISOString() }
  })
}

export function ageInDays(dobIso: string | null | undefined, now: Date = new Date()): number | null {
  if (!dobIso) return null
  const dob = startOfDay(new Date(dobIso))
  if (!Number.isFinite(dob)) return null
  return Math.max(0, Math.floor((startOfDay(now) - dob) / 86_400_000))
}

export function visitTypeForKind(kind: MemberKind): string {
  if (kind === 'MOTHER') return 'ANC'
  if (kind === 'CHILD') return 'HBNC'
  return 'GENERAL'
}

// --- Referral chain (bheja → dekha → lab → dawai → band) ---

export const REFERRAL_STEPS = ['SENT', 'SEEN', 'LAB', 'DISPENSED', 'CLOSED'] as const
export type ReferralStep = (typeof REFERRAL_STEPS)[number]

/** Normalize backend status spellings onto the five chain steps. */
export function referralStep(status: string | null | undefined): ReferralStep {
  const s = (status ?? '').toUpperCase()
  if (s.includes('CLOS')) return 'CLOSED'
  if (s.includes('DISPENS') || s.includes('MEDICINE') || s.includes('DELIVER')) return 'DISPENSED'
  if (s.includes('LAB') || s.includes('REPORT') || s.includes('TEST')) return 'LAB'
  if (s.includes('SEEN') || s.includes('REACH') || s.includes('ARRIV') || s.includes('ACCEPT')) return 'SEEN'
  if (s.includes('DONE') || s.includes('COMPLETE')) return 'CLOSED'
  return 'SENT'
}
