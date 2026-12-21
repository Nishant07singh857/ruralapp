// ASHA panel — pure domain rules (no DB, no network; unit-tested).
//
// Source: swasth-asha-panel-plan.md §3 (NHM/ASHA-training danger signs).
// IMPORTANT: ye app NIDAAN (diagnosis) nahi karta. Ye sirf checklist ke
// jawabon par niyam lagakar "bhejo / nazar rakho / ghar par dekhbhal"
// ka sanket deta hai. Doctor ka faisla aakhri hai; shaq ho to bhejo.
// Launch se pehle har checklist ki clinical validation zaroori hai.
//
// Sign keys stable english snake_case hain — frontend (visit form,
// danger-check screen) WAHI keys bhejega jo yahan export hoti hain.
// Key kabhi rename mat karo; nayi key jodo to purani rehne do (offline
// purane phone se sync aata hai).

export type AshaMemberKind = 'MOTHER' | 'CHILD' | 'ADULT'
export type DangerResult = 'RED' | 'YELLOW' | 'GREEN'
export type ReferralStatus = 'SENT' | 'SEEN' | 'LAB' | 'DISPENSED' | 'CLOSED'
export type ReferralUrgency = 'RED' | 'YELLOW'

export const ASHA_MEMBER_KINDS = ['MOTHER', 'CHILD', 'ADULT'] as const
export const DANGER_RESULTS = ['RED', 'YELLOW', 'GREEN'] as const
export const REFERRAL_STATUSES = ['SENT', 'SEEN', 'LAB', 'DISPENSED', 'CLOSED'] as const
export const REFERRAL_URGENCIES = ['RED', 'YELLOW'] as const

// Visit types (free string in DB, ye canonical list hai frontend ke liye)
export const ASHA_VISIT_TYPES = [
  'ANC', // garbhvati jaanch
  'PNC', // delivery ke baad maa
  'HBNC', // navjaat ghar-visit (din 3/7/14/21/28/42)
  'HBYC', // chhota bachcha (3/6/9/12/15 mahine)
  'DANGER_CHECK',
  'FOLLOW_UP',
  'GENERAL',
] as const
export type AshaVisitType = (typeof ASHA_VISIT_TYPES)[number]

// ---- Plan §3: maa ke danger sign (pregnancy) — koi ek bhi = RED ----
export const MOTHER_DANGER_SIGNS = [
  'vaginal_bleeding', // yoni se khoon behna
  'severe_headache', // tez sir dard (high BP sanket)
  'blurred_vision', // dhundla dikhai
  'face_hand_swelling', // chehre/haath par sujan
  'convulsions', // daura (fits)
  'high_fever', // tez bukhaar
  'breathlessness', // saans phoolna
  'severe_pallor', // bahut peela padna (khoon ki kami)
  'severe_abdominal_pain', // pet me tez dard
  'reduced_baby_movement', // bachche ki harkat kam ya band
  'water_break_before_pain', // dard se pehle paani behna
  'labour_over_12_hours', // prasav dard 12 ghante se zyada
] as const

// ---- Plan §3: delivery ke baad maa — RED ----
export const POSTPARTUM_DANGER_SIGNS = [
  'heavy_bleeding', // 5 minute me 1 pad se zyada bheegna
  'high_fever', // bukhaar
  'foul_discharge', // badboodar sraav
  'severe_abdominal_pain', // tez pet dard
  'convulsions', // daura
  'severe_sadness', // bahut udaasi / bachche me man na lagna
] as const

// ---- Plan §3: navjaat ke danger sign — RED ----
export const NEWBORN_DANGER_SIGNS = [
  'unable_to_breastfeed', // doodh na pee pana
  'convulsions', // daura
  'fast_breathing', // tez saans (60+/minute)
  'chest_indrawing', // chhaati dhansna
  'body_too_cold', // shareer bahut thanda
  'body_too_hot', // shareer bahut garam
  'lethargic_floppy', // bahut sust / dheela
  'yellow_palms_soles', // hatheli-tala peela
  'umbilical_redness_pus', // naal laal / mavaad wali
] as const

// ADULT (CBAC/NCD taraf ka aam member): maa/navjaat wale khaas sign
// nahi, par ye aam gambheer sanket RED hi rahenge.
export const ADULT_DANGER_SIGNS = [
  'convulsions',
  'breathlessness',
  'high_fever',
  'severe_abdominal_pain',
  'heavy_bleeding',
  'vaginal_bleeding',
  'severe_headache',
  'blurred_vision',
  'severe_pallor',
  'unconscious', // behosh — aam gambheer sanket
] as const

// ---- Plan §3: high-risk maa (pehle se nishan) — YELLOW ----
export const HIGH_RISK_FACTORS = [
  'age_under_18',
  'age_over_35',
  'height_under_145cm',
  'previous_caesarean',
  'previous_stillbirth',
  'previous_heavy_bleeding',
  'twins',
  'chronic_hypertension', // BP ki bimaari
  'diabetes', // sugar
  'heart_disease', // dil ki bimaari
  'hb_below_7', // Hb 7 se kam
] as const

export type MotherDangerSign = (typeof MOTHER_DANGER_SIGNS)[number]
export type PostpartumDangerSign = (typeof POSTPARTUM_DANGER_SIGNS)[number]
export type NewbornDangerSign = (typeof NEWBORN_DANGER_SIGNS)[number]
export type HighRiskFactor = (typeof HIGH_RISK_FACTORS)[number]

/** Kind ke hisaab se kaun se sign RED karte hain. MOTHER me pregnancy +
 *  delivery-baad dono list (member kind ek hi hai; visitType alag hai). */
export function dangerSignsForKind(kind: AshaMemberKind): readonly string[] {
  switch (kind) {
    case 'MOTHER':
      return [...new Set<string>([...MOTHER_DANGER_SIGNS, ...POSTPARTUM_DANGER_SIGNS])]
    case 'CHILD':
      return NEWBORN_DANGER_SIGNS
    case 'ADULT':
      return ADULT_DANGER_SIGNS
  }
}

/**
 * Purane/frontend code naam -> canonical key. Frontend apni list se
 * bhejta hai; alias na ho to asal danger sign anjaan bankar sirf
 * YELLOW hota — ye map us khatre ko band karta hai. Reasons me hamesha
 * canonical key aati hai.
 */
export const SIGN_ALIASES: Record<string, string> = {
  bleeding: 'vaginal_bleeding',
  swelling_face_hands: 'face_hand_swelling',
  fits: 'convulsions',
  water_leaking: 'water_break_before_pain',
  prolonged_labour: 'labour_over_12_hours',
  not_feeding: 'unable_to_breastfeed',
  body_too_cold_or_hot: 'body_too_hot',
  lethargic: 'lethargic_floppy',
  cord_red_pus: 'umbilical_redness_pus',
  severe_pain: 'severe_abdominal_pain',
}

export function normalizeSignKey(sign: string): string {
  return SIGN_ALIASES[sign] ?? sign
}

const ALL_KNOWN_SIGNS = new Set<string>([
  ...MOTHER_DANGER_SIGNS,
  ...POSTPARTUM_DANGER_SIGNS,
  ...NEWBORN_DANGER_SIGNS,
  ...ADULT_DANGER_SIGNS,
])

export interface DangerInput {
  kind: AshaMemberKind
  signs?: string[] | null
  systolic?: number | null
  diastolic?: number | null
  tempC?: number | null
  weightKg?: number | null
  highRisk?: string[] | null
}

export interface DangerEvaluation {
  result: DangerResult
  /** Stable reason codes: 'sign:<key>', 'bp_high',
   *  'newborn_weight_below_1_8', 'high_risk:<key>', 'unknown_sign:<key>' */
  reasons: string[]
}

// Seemayein (plan §3): BP >= 140/90 RED; navjaat wazan < 1.8 kg RED.
export const BP_SYSTOLIC_RED = 140
export const BP_DIASTOLIC_RED = 90
export const NEWBORN_WEIGHT_RED_KG = 1.8

/**
 * Khatra jaanch — pure function, server aur (chaaho to) client dono
 * yahi chalate hain; server ka nateeja hi record hota hai.
 * - Kind ka koi danger sign haan => RED
 * - BP >=140 systolic YA >=90 diastolic => RED
 * - CHILD wazan < 1.8 kg => RED
 * - High-risk factor (maa) => YELLOW (zyada nazar, doctor ke paas delivery)
 * - Anjaan sign key => YELLOW (galat key chup-chaap GREEN na ban jaaye;
 *   shaq ho to bhejo wala niyam)
 * - Kuch nahi => GREEN
 * tempC par koi numeric seema plan me nahi hai (bukhaar sign se aata
 * hai), isliye invent nahi ki gayi.
 */
export function evaluateDanger(input: DangerInput): DangerEvaluation {
  const reasons: string[] = []
  let red = false
  let yellow = false

  const relevant = new Set(dangerSignsForKind(input.kind))
  for (const rawSign of input.signs ?? []) {
    const sign = normalizeSignKey(rawSign)
    if (relevant.has(sign)) {
      red = true
      reasons.push(`sign:${sign}`)
    } else if (!ALL_KNOWN_SIGNS.has(sign)) {
      yellow = true
      reasons.push(`unknown_sign:${sign}`)
    }
    // Dusre kind ka jaana-pehchana sign (jaise CHILD par vaginal_bleeding)
    // is kind ke liye niyam nahi hai — ignore, par unknown bhi nahi.
  }

  const sys = input.systolic ?? null
  const dia = input.diastolic ?? null
  if ((sys !== null && sys >= BP_SYSTOLIC_RED) || (dia !== null && dia >= BP_DIASTOLIC_RED)) {
    red = true
    reasons.push('bp_high')
  }

  if (input.kind === 'CHILD' && input.weightKg != null && input.weightKg < NEWBORN_WEIGHT_RED_KG) {
    red = true
    reasons.push('newborn_weight_below_1_8')
  }

  for (const factor of input.highRisk ?? []) {
    // High-risk nishan maa ke liye hai; dusre kind par aaye to bhi
    // YELLOW hi rakho (nazar zyada, nuksaan nahi).
    yellow = true
    reasons.push(`high_risk:${factor}`)
  }

  return { result: red ? 'RED' : yellow ? 'YELLOW' : 'GREEN', reasons }
}

// ---- Referral chain transitions (doctor panel) ----
// SENT -> SEEN -> LAB -> DISPENSED -> CLOSED. Sirf aage; kadam chhodna
// chalega (doctor seedha CLOSED kar sakta hai), peeche kabhi nahi,
// CLOSED ke baad kuch nahi. Status kabhi apne-aap nahi badalta — sirf
// doctor ke dabane par (API me), ye function sirf guard hai.
export function canTransitionReferral(from: string, to: string): boolean {
  const fromIdx = (REFERRAL_STATUSES as readonly string[]).indexOf(from)
  const toIdx = (REFERRAL_STATUSES as readonly string[]).indexOf(to)
  if (fromIdx === -1 || toIdx === -1) return false
  if (from === 'CLOSED') return false
  return toIdx > fromIdx
}

export function nextReferralStatuses(from: string): ReferralStatus[] {
  return REFERRAL_STATUSES.filter((s) => canTransitionReferral(from, s))
}

/** Referral abhi khula hai (chain chal rahi hai) ya band. */
export function isReferralOpen(status: string): boolean {
  return status !== 'CLOSED' && (REFERRAL_STATUSES as readonly string[]).includes(status)
}

// ---- Offline sync idempotency (pure hissa) ----
// Har visit/referral phone par bana clientId laata hai. Server
// clientId par unique hai: dobara sync = wahi record, duplicate nahi.

/** Ek hi batch ke andar duplicate clientId hatao (pehla jeet-ta hai). */
export function dedupeByClientId<T extends { clientId: string }>(items: T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of items) {
    if (seen.has(item.clientId)) continue
    seen.add(item.clientId)
    out.push(item)
  }
  return out
}

/**
 * Sync plan: kaun se item naye banege, kaun pehle se server par hain
 * (unka maujooda record hi jawab me jayega, dobara create nahi).
 */
export function planSync<T extends { clientId: string }>(
  existingClientIds: Iterable<string>,
  items: T[],
): { toCreate: T[]; alreadySynced: T[] } {
  const existing = new Set(existingClientIds)
  const toCreate: T[] = []
  const alreadySynced: T[] = []
  for (const item of dedupeByClientId(items)) {
    if (existing.has(item.clientId)) alreadySynced.push(item)
    else toCreate.push(item)
  }
  return { toCreate, alreadySynced }
}
