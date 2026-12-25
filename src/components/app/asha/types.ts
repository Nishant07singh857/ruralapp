// ASHA panel contract types (backend: /api/v1/asha/*, /api/v1/doctor/asha-referrals).
// Shapes follow the agreed API contract; optional fields stay optional so a
// partial backend payload degrades to an honest empty state, never a crash.

export type AshaResult = 'RED' | 'YELLOW' | 'GREEN'
export type MemberKind = 'MOTHER' | 'CHILD' | 'OTHER'

export interface AshaWorker {
  village?: string | null
  block?: string | null
  district?: string | null
  language?: string | null
}

export interface AshaCounts {
  households: number
  mothers: number
  children: number
  redOpen: number
  pendingReferrals: number
}

export interface AshaTodayItem {
  memberId: string
  name: string
  kind: string
  householdHead?: string | null
  householdId?: string | null
  lastResult?: string | null
  urgency?: string | null
  highRisk?: boolean | string[] | null
  edd?: string | null
  dob?: string | null
}

export interface AshaMe {
  worker: AshaWorker
  counts: AshaCounts
  today: AshaTodayItem[]
  followups: AshaTodayItem[]
}

export interface AshaMember {
  id: string
  name: string
  kind: string
  edd?: string | null
  dob?: string | null
  pregnancyWeek?: number | null
  birthWeightKg?: number | null
  highRisk?: boolean | string[] | null
  lastResult?: string | null
}

export interface AshaHousehold {
  id: string
  headName: string
  landmark?: string | null
  village?: string | null
  phone?: string | null
  demo?: boolean | null
  members: AshaMember[]
}

export interface AshaVisitRecord {
  id: string
  memberId?: string | null
  visitType?: string | null
  type?: string | null
  result?: string | null
  reasons?: string[] | null
  systolic?: number | null
  diastolic?: number | null
  tempC?: number | null
  weightKg?: number | null
  recordedAt?: string | null
  createdAt?: string | null
}

export interface AshaHouseholdDetail extends AshaHousehold {
  visits: AshaVisitRecord[]
}

export interface AshaReferralEvent {
  status: string
  createdAt: string
  note?: string | null
}

export interface AshaReferral {
  id: string
  status: string
  urgency?: string | null
  reason?: string | null
  signs?: string[] | null
  createdAt: string
  seenAt?: string | null
  labAt?: string | null
  dispensedAt?: string | null
  closedAt?: string | null
  member?: { name: string; kind?: string | null } | null
  household?: { headName: string; village?: string | null } | null
  events?: AshaReferralEvent[] | null
}

/** Normalize any backend kind spelling to the three UI kinds. */
export function memberKind(kind: string | null | undefined): MemberKind {
  const k = (kind ?? '').toUpperCase()
  if (k.includes('MOTHER') || k.includes('PREGNAN') || k === 'ANC' || k.includes('WOMAN')) return 'MOTHER'
  if (
    k.includes('CHILD') || k.includes('NEWBORN') || k.includes('BABY') ||
    k.includes('INFANT') || k === 'HBNC'
  ) return 'CHILD'
  return 'OTHER'
}

/** Normalize result spellings (RED/LAAL/HIGH...) to the traffic light. */
export function normalizeResult(value: string | null | undefined): AshaResult | null {
  if (!value) return null
  const v = value.trim().toUpperCase()
  // Negated spellings (NOT_RED, NON_URGENT, ABNORMAL) must not match by
  // substring — unknown stays null and callers treat it as YELLOW.
  if (v.startsWith('NOT') || v.startsWith('NON') || v === 'ABNORMAL') return null
  if (v === 'RED' || v === 'LAAL' || v === 'HIGH' || v === 'URGENT' || v === 'CRITICAL') return 'RED'
  if (v === 'YELLOW' || v === 'PEELA' || v === 'MEDIUM' || v === 'WATCH' || v === 'MODERATE') return 'YELLOW'
  if (v === 'GREEN' || v === 'HARA' || v === 'LOW' || v === 'NORMAL' || v === 'SAFE') return 'GREEN'
  return null
}

export const RESULT_ORDER: Record<AshaResult, number> = { RED: 0, YELLOW: 1, GREEN: 2 }

/** Red cases first, then yellow, then the rest — stable within a band. */
export function sortByResult<T extends { lastResult?: string | null }>(items: T[] | null | undefined): T[] {
  return (Array.isArray(items) ? items.filter(Boolean) : [])
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const ra = normalizeResult(a.item.lastResult)
      const rb = normalizeResult(b.item.lastResult)
      const oa = ra ? RESULT_ORDER[ra] : 3
      const ob = rb ? RESULT_ORDER[rb] : 3
      return oa - ob || a.index - b.index
    })
    .map(({ item }) => item)
}
