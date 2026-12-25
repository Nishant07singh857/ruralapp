'use client'

// ASHA API wrappers over the shared api-client (envelope unwrap wahi:
// success -> data, galti -> Error with .code/.status). List endpoints
// contract me bare array hain; {items:[...]} bhi sah lete hain taaki
// backend ki chhoti shape-badlav par screen na toote.

import { api } from '@/lib/api-client'
import {
  buildSyncPayload, currentQueueOwnerUserId, filterQueueForUser, isQueueableError,
  loadQueue, markAttempts, removeFromQueue,
} from './offline-queue'
import {
  normalizeResult,
  type AshaHousehold, type AshaHouseholdDetail, type AshaMe, type AshaReferral, type AshaResult,
} from './types'

function asArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[]
  if (value && typeof value === 'object' && Array.isArray((value as { items?: unknown }).items)) {
    return (value as { items: T[] }).items
  }
  return []
}

export async function fetchAshaMe(): Promise<AshaMe> {
  const data = await api.get<AshaMe>('/asha/me')
  return {
    worker: data?.worker ?? {},
    counts: {
      households: data?.counts?.households ?? 0,
      mothers: data?.counts?.mothers ?? 0,
      children: data?.counts?.children ?? 0,
      redOpen: data?.counts?.redOpen ?? 0,
      pendingReferrals: data?.counts?.pendingReferrals ?? 0,
    },
    today: asArray(data?.today),
    followups: asArray<AshaMe['followups'][number]>(data?.followups).map((f) => ({
      ...f,
      lastResult: f.lastResult ?? f.urgency ?? null,
    })),
  }
}

export async function fetchHouseholds(q: string): Promise<AshaHousehold[]> {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''
  const data = await api.get<unknown>(`/asha/households${qs}`)
  return asArray<AshaHousehold>(data).map((h) => ({ ...h, members: asArray(h.members) }))
}

export interface NewHouseholdInput {
  headName: string
  landmark?: string
  phone?: string
  consentGiven: boolean
  members: { name: string; kind: string; edd?: string; dob?: string }[]
}

export async function createHousehold(input: NewHouseholdInput): Promise<AshaHousehold> {
  return api.post<AshaHousehold>('/asha/households', input)
}

export async function fetchHousehold(id: string): Promise<AshaHouseholdDetail> {
  const data = await api.get<AshaHouseholdDetail>(`/asha/households/${encodeURIComponent(id)}`)
  return { ...data, members: asArray(data?.members), visits: asArray(data?.visits) }
}

export interface VisitInput {
  clientId: string
  memberId: string
  visitType: string
  answers: Record<string, boolean>
  systolic?: number
  diastolic?: number
  tempC?: number
  weightKg?: number
  recordedAt: string
}

export interface VisitOutcome {
  visitId?: string
  result: AshaResult | string
  reasons: string[]
}

export async function postVisit(input: VisitInput): Promise<VisitOutcome> {
  const data = await api.post<{ visit?: { id?: string; result?: string; reasons?: string[] } }>(
    '/asha/visits', input,
  )
  return {
    visitId: data?.visit?.id,
    // Unknown/missing server result is NEVER green: peela = doctor ko bhejo.
    result: normalizeResult(data?.visit?.result) ?? 'YELLOW',
    reasons: data?.visit?.reasons ?? [],
  }
}

export async function postDangerCheck(input: {
  kind: string
  signs: string[]
  systolic?: number
  diastolic?: number
  tempC?: number
  weightKg?: number
  highRisk?: boolean
}): Promise<{ result: string; reasons: string[] }> {
  const data = await api.post<{ result?: string; reasons?: string[] }>('/asha/danger-check', input)
  return { result: normalizeResult(data?.result) ?? 'YELLOW', reasons: data?.reasons ?? [] }
}

export async function fetchReferrals(): Promise<AshaReferral[]> {
  const data = await api.get<unknown>('/asha/referrals')
  return asArray<AshaReferral>(data)
}

export interface ReferralInput {
  clientId: string
  memberId: string
  visitId?: string
  reason: string
  signs: string[]
  urgency: string
}

export async function postReferral(input: ReferralInput): Promise<{ id?: string }> {
  const data = await api.post<{ referral?: { id?: string }; id?: string }>('/asha/referrals', input)
  return { id: data?.referral?.id ?? data?.id }
}

let syncInFlight: Promise<number> | null = null

/**
 * Queue sync karo: ek POST /asha/sync, safal hone par bheje gaye item
 * queue se hatein. Asafal ho to item wahin rahte hain (attempts badhta
 * hai) aur error upar jata hai — jhootha "sync ho gaya" kabhi nahi.
 * Returns kitne item sync hue.
 */
export function syncQueue(): Promise<number> {
  if (syncInFlight) return syncInFlight
  syncInFlight = (async () => {
    // loadQueue decrypts (and migrates legacy plaintext); a decrypt
    // failure throws QueueDecryptError and the envelope stays put.
    let items: Awaited<ReturnType<typeof loadQueue>> = []
    try {
      // Shared phone: sirf current ASHA ke bound item sync honge.
      // Dusre owner ke (ya legacy unbound) item queue me surakshit
      // rehte hain — na sync, na delete.
      items = filterQueueForUser(await loadQueue(), await currentQueueOwnerUserId())
      if (items.length === 0) return 0
      const res = await api.post<{ errors?: { clientId: string }[] }>(
        '/asha/sync', buildSyncPayload(items),
      )
      // Per-item galti wale item queue me rahenge — 200 aane par sab
      // saaf kar dena jhootha "sync ho gaya" hota.
      const failedIds = new Set((res?.errors ?? []).map((e) => e.clientId))
      const doneIds = items.map((q) => q.clientId).filter((id) => !failedIds.has(id))
      await removeFromQueue(doneIds)
      if (failedIds.size > 0) {
        await markAttempts([...failedIds])
        throw new Error('SYNC_PARTIAL')
      }
      return doneIds.length
    } catch (error) {
      if (items.length > 0) {
        await markAttempts(items.map((q) => q.clientId)).catch(() => {})
      }
      throw error
    } finally {
      syncInFlight = null
    }
  })()
  return syncInFlight
}

export { isQueueableError }

// --- Member context stash -------------------------------------------------
// Visit/danger/referral screens ko member ka naam/kind chahiye, par naam
// URL query me nahi daalna (PHI URL me nahi). Navigation se pehle
// sessionStorage me rakho; screen memberId milakar padhti hai. Refresh
// par bhi bacha rahta hai, tab band hone par saaf.

export interface MemberContext {
  memberId: string
  name: string
  kind: string
  householdId?: string
  householdHead?: string
  highRisk?: boolean
}

const MEMBER_CTX_KEY = 'swasth-asha-member-ctx'
const REFERRAL_DRAFT_KEY = 'swasth-asha-referral-draft'

export function stashMemberContext(ctx: MemberContext): void {
  try { sessionStorage.setItem(MEMBER_CTX_KEY, JSON.stringify(ctx)) } catch { /* ignore */ }
}

export function readMemberContext(memberId: string | undefined): MemberContext | null {
  if (!memberId) return null
  try {
    const raw = sessionStorage.getItem(MEMBER_CTX_KEY)
    if (!raw) return null
    const ctx = JSON.parse(raw) as MemberContext
    return ctx.memberId === memberId ? ctx : null
  } catch {
    return null
  }
}

export interface ReferralDraft {
  memberId: string
  visitId?: string
  signs: string[]
  urgency: string
  reason?: string
}

export function stashReferralDraft(draft: ReferralDraft): void {
  try { sessionStorage.setItem(REFERRAL_DRAFT_KEY, JSON.stringify(draft)) } catch { /* ignore */ }
}

export function clearReferralDraft(): void {
  try { sessionStorage.removeItem(REFERRAL_DRAFT_KEY) } catch { /* ignore */ }
}

/** Visit/danger form draft (long form): answers + vitals survive a
 *  refresh or accidental back, keyed by member so one member's
 *  answers never leak into another's form. sessionStorage only
 *  (clinical answers; tab close clears). Cleared on outcome. */
export interface VisitDraft {
  memberId: string
  answers: Record<string, boolean>
  vitals: { systolic: string; diastolic: string; tempC: string; weightKg: string }
  step?: number
}

const visitDraftKey = (kind: 'visit' | 'danger') => `swasth-asha-${kind}-draft`

export function stashVisitDraft(kind: 'visit' | 'danger', draft: VisitDraft): void {
  try { sessionStorage.setItem(visitDraftKey(kind), JSON.stringify(draft)) } catch { /* ignore */ }
}

export function readVisitDraft(kind: 'visit' | 'danger', memberId: string | undefined): VisitDraft | null {
  if (!memberId) return null
  try {
    const raw = sessionStorage.getItem(visitDraftKey(kind))
    if (!raw) return null
    const draft = JSON.parse(raw) as VisitDraft
    if (draft.memberId !== memberId || typeof draft.answers !== 'object' || !draft.answers) return null
    return {
      memberId,
      answers: draft.answers,
      vitals: {
        systolic: draft.vitals?.systolic ?? '', diastolic: draft.vitals?.diastolic ?? '',
        tempC: draft.vitals?.tempC ?? '', weightKg: draft.vitals?.weightKg ?? '',
      },
      step: typeof draft.step === 'number' ? draft.step : undefined,
    }
  } catch {
    return null
  }
}

export function clearVisitDraft(kind: 'visit' | 'danger'): void {
  try { sessionStorage.removeItem(visitDraftKey(kind)) } catch { /* ignore */ }
}

export function readReferralDraft(memberId: string | undefined): ReferralDraft | null {
  if (!memberId) return null
  try {
    const raw = sessionStorage.getItem(REFERRAL_DRAFT_KEY)
    if (!raw) return null
    const draft = JSON.parse(raw) as ReferralDraft
    return draft.memberId === memberId ? draft : null
  } catch {
    return null
  }
}
