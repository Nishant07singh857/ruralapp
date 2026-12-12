// Radius broadcast for medicine requests (product-60d, worker D).
//
// Pure selection/ranking/anonymization helpers (unit-tested, no DB import)
// + db-injected orchestration used by the medicine-request routes.
//
// Selection contract (selectBroadcastTargets):
//   - Only APPROVED (verified) pharmacies are ever targeted.
//   - With patient/request geo: nearest pharmacies by haversine distance,
//     within the request radius first (max 15). If fewer than 10 are inside
//     the radius, fill up to 10 with the next-nearest (hard cap 50 km —
//     beyond that delivery is not realistic), then with same-city
//     pharmacies that have no geo on file (matchType CITY, distance null).
//   - Without geo: same-city match (case-insensitive), else same pincode
//     prefix (first 3 digits, matchType PINCODE), else NO targets. We do
//     not blast every pharmacy in the country: an anonymized request with
//     zero targets stays OPEN and the patient is told no nearby verified
//     pharmacy was found (request.broadcast.targetCount === 0).
//   - Response SLA: pharmacies must respond within RESPONSE_SLA_MINUTES
//     (30) of notification; target.expiresAt / request.responseDueAt carry
//     the deadline and expireBroadcastTargets() sweeps lapsed targets.
//
// Privacy contract: pharmacies see an anonymized request (medicine,
// quantity, city/pincode, redacted notes, distance) until the patient
// selects their response. Patient name/phone/email/address/exact geo are
// stripped by anonymizeRequestForPharmacy() and never put in notification
// or realtime payloads.
//
// Ranking contract (rankResponses), weights sum to 1:
//   price 0.40 (peer-normalized, cheapest = 1), distance 0.25
//   (peer-normalized, nearest = 1; unknown distance = neutral 0.5),
//   response time 0.20 (1 at instant, 0 at/after the 30-min SLA),
//   rating 0.15 (rating/5). NOT_AVAILABLE responses are unranked (last).

import { relay, channels, events } from '@/lib/realtime'
import { isMessagingConfigured, sendWhatsApp } from '@/lib/messaging'

export const BROADCAST_MIN_TARGETS = 10
export const BROADCAST_MAX_TARGETS = 15
export const BROADCAST_EXPANSION_CAP_KM = 50
export const RESPONSE_SLA_MINUTES = 30

export const RANKING_WEIGHTS = {
  price: 0.4,
  distance: 0.25,
  responseTime: 0.2,
  rating: 0.15,
} as const

export interface GeoPoint {
  latitude?: number | null
  longitude?: number | null
}

export interface BroadcastPharmacy extends GeoPoint {
  id: string
  userId?: string | null
  name?: string
  city?: string | null
  pincode?: string | null
  rating?: number | null
  verificationStatus?: string | null
  serviceRadiusKm?: number | null
}

export interface BroadcastOrigin extends GeoPoint {
  city?: string | null
  pincode?: string | null
  radiusKm?: number | null
}

export interface BroadcastTargetSelection {
  pharmacyId: string
  distanceKm: number | null
  matchType: 'GEO' | 'CITY' | 'PINCODE'
}

function isValidGeo<T extends GeoPoint>(p: T | null | undefined): p is T & { latitude: number; longitude: number } {
  return (
    !!p &&
    typeof p.latitude === 'number' &&
    typeof p.longitude === 'number' &&
    Number.isFinite(p.latitude) &&
    Number.isFinite(p.longitude) &&
    Math.abs(p.latitude) <= 90 &&
    Math.abs(p.longitude) <= 180 &&
    !(p.latitude === 0 && p.longitude === 0)
  )
}

/** Great-circle distance in km (haversine, R=6371). */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  if (!isValidGeo(a) || !isValidGeo(b)) return Number.POSITIVE_INFINITY
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.latitude - a.latitude)
  const dLng = toRad(b.longitude - a.longitude)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

const normCity = (c?: string | null) => (c || '').trim().toLowerCase()
const pinPrefix = (p?: string | null) => (p || '').replace(/\D/g, '').slice(0, 3)

export function selectBroadcastTargets(
  pharmacies: BroadcastPharmacy[],
  origin: BroadcastOrigin,
  opts: { min?: number; max?: number } = {},
): { targets: BroadcastTargetSelection[]; mode: 'GEO' | 'CITY' | 'PINCODE' | 'NONE' } {
  const min = opts.min ?? BROADCAST_MIN_TARGETS
  const max = opts.max ?? BROADCAST_MAX_TARGETS
  const verified = (pharmacies || []).filter(
    (p) => p && p.id && (!p.verificationStatus || p.verificationStatus === 'APPROVED'),
  )
  const byRating = (a: BroadcastPharmacy, b: BroadcastPharmacy) =>
    (b.rating || 0) - (a.rating || 0)

  if (isValidGeo(origin)) {
    const radiusKm = Math.min(Math.max(origin.radiusKm ?? 10, 1), 50)
    const withDistance = verified
      .filter(isValidGeo)
      .map((p) => ({ p, distanceKm: haversineKm(origin, p) }))
      .sort((a, b) => a.distanceKm - b.distanceKm || byRating(a.p, b.p))

    const targets: BroadcastTargetSelection[] = []
    const seen = new Set<string>()
    const push = (t: BroadcastTargetSelection) => {
      if (!seen.has(t.pharmacyId) && targets.length < max) {
        seen.add(t.pharmacyId)
        targets.push(t)
      }
    }
    // 1) Inside the requested radius, nearest first, up to max.
    for (const { p, distanceKm } of withDistance) {
      if (distanceKm <= radiusKm) {
        push({ pharmacyId: p.id, distanceKm: round2(distanceKm), matchType: 'GEO' })
      }
    }
    // 2) Fill to min with next-nearest (hard cap), rural sparsity.
    if (targets.length < min) {
      for (const { p, distanceKm } of withDistance) {
        if (targets.length >= min) break
        if (distanceKm <= BROADCAST_EXPANSION_CAP_KM) {
          push({ pharmacyId: p.id, distanceKm: round2(distanceKm), matchType: 'GEO' })
        }
      }
    }
    // 3) Still short: same-city pharmacies without geo on file.
    if (targets.length < min && normCity(origin.city)) {
      for (const p of verified.filter((x) => !isValidGeo(x) && normCity(x.city) === normCity(origin.city)).sort(byRating)) {
        if (targets.length >= min) break
        push({ pharmacyId: p.id, distanceKm: null, matchType: 'CITY' })
      }
    }
    return { targets, mode: targets.length ? 'GEO' : 'NONE' }
  }

  // No geo: city match, then pincode-prefix match, then none (documented).
  if (normCity(origin.city)) {
    const cityMatches = verified
      .filter((p) => normCity(p.city) === normCity(origin.city))
      .sort(byRating)
      .slice(0, max)
    if (cityMatches.length) {
      return {
        targets: cityMatches.map((p) => ({ pharmacyId: p.id, distanceKm: null, matchType: 'CITY' as const })),
        mode: 'CITY',
      }
    }
  }
  if (pinPrefix(origin.pincode).length === 3) {
    const pinMatches = verified
      .filter((p) => pinPrefix(p.pincode) === pinPrefix(origin.pincode))
      .sort(byRating)
      .slice(0, max)
    if (pinMatches.length) {
      return {
        targets: pinMatches.map((p) => ({ pharmacyId: p.id, distanceKm: null, matchType: 'PINCODE' as const })),
        mode: 'PINCODE',
      }
    }
  }
  return { targets: [], mode: 'NONE' }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function responseDueAt(from: Date, slaMinutes: number = RESPONSE_SLA_MINUTES): Date {
  return new Date(from.getTime() + slaMinutes * 60 * 1000)
}

// ---------- Response ranking (pure) ----------

export interface RankableResponse {
  id: string
  status: string
  /** paise (BigInt serialized as number by the API layer) */
  price?: number | bigint | null
  distanceKm?: number | null
  rating?: number | null
  createdAt: Date | string
  selected?: boolean
}

export interface RankedResponse<T extends RankableResponse> {
  response: T
  rank: number | null // 1-based among eligible; null for NOT_AVAILABLE
  rankScore: number | null // 0-100, 1dp
  breakdown: { price: number; distance: number; responseTime: number; rating: number } | null
}

const ELIGIBLE = ['AVAILABLE', 'PARTIALLY_AVAILABLE', 'CAN_SOURCE']

export function rankResponses<T extends RankableResponse>(
  responses: T[],
  ctx: { requestCreatedAt: Date | string; slaMinutes?: number },
): RankedResponse<T>[] {
  const sla = ctx.slaMinutes ?? RESPONSE_SLA_MINUTES
  const createdMs = new Date(ctx.requestCreatedAt).getTime()
  const eligible = (responses || []).filter((r) => ELIGIBLE.includes(r.status))
  const ineligible = (responses || []).filter((r) => !ELIGIBLE.includes(r.status))

  const prices = eligible.map((r) => (r.price == null ? null : Number(r.price))).filter((v): v is number => v != null && v > 0)
  const distances = eligible.map((r) => r.distanceKm).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  // Peer-normalized inverted score: best = 1, worst = 0, sole/equal = 1.
  const inverted = (value: number, all: number[]) => {
    if (!all.length) return 0.5
    const lo = Math.min(...all)
    const hi = Math.max(...all)
    if (hi === lo) return 1
    return 1 - (value - lo) / (hi - lo)
  }

  const scored = eligible.map((r) => {
    const price = r.price == null ? null : Number(r.price)
    const breakdown = {
      price: price != null && price > 0 ? inverted(price, prices) : 0,
      distance:
        typeof r.distanceKm === 'number' && Number.isFinite(r.distanceKm)
          ? inverted(r.distanceKm, distances)
          : 0.5,
      responseTime: clamp01(1 - Math.max(0, (new Date(r.createdAt).getTime() - createdMs) / 60000) / sla),
      rating: clamp01((r.rating || 0) / 5),
    }
    const rankScore =
      Math.round(
        (breakdown.price * RANKING_WEIGHTS.price +
          breakdown.distance * RANKING_WEIGHTS.distance +
          breakdown.responseTime * RANKING_WEIGHTS.responseTime +
          breakdown.rating * RANKING_WEIGHTS.rating) *
          1000,
      ) / 10
    return { response: r, rankScore, breakdown }
  })

  scored.sort(
    (a, b) =>
      b.rankScore - a.rankScore ||
      new Date(a.response.createdAt).getTime() - new Date(b.response.createdAt).getTime(),
  )

  return [
    ...scored.map((s, i) => ({ response: s.response, rank: i + 1, rankScore: s.rankScore, breakdown: s.breakdown })),
    ...ineligible.map((r) => ({ response: r, rank: null, rankScore: null, breakdown: null })),
  ]
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n))
}

// ---------- Anonymization (pure) ----------

/** Redact phone/email-looking substrings from free text shown to pharmacies. */
export function redactContactInfo(text: string | null | undefined): string | null {
  if (!text) return null
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[hidden]')
    .replace(/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, '[hidden]')
    .replace(/\b\d{10,}\b/g, '[hidden]')
}

export interface AnonymizedRequest {
  id: string
  medicineName: string
  medicineId: string | null
  quantity: number
  status: string
  radiusKm: number
  city: string | null
  pincode: string | null
  notes: string | null
  hasPrescription: boolean
  prescriptionId: string | null
  createdAt: Date | string
  expiresAt: Date | string | null
  responseDueAt: Date | string | null
  distanceKm: number | null
  anonymized: boolean
  // Only present after the patient selects this pharmacy:
  patient?: { name: string; phone: string | null; address: string | null }
}

/**
 * Strip patient identity for pharmacy-facing views. `revealPatient` must
 * only be true when this pharmacy's response was selected by the patient
 * (or for admin, who does not use this projection).
 */
export function anonymizeRequestForPharmacy(
  request: any,
  opts: { distanceKm?: number | null; revealPatient?: boolean } = {},
): AnonymizedRequest {
  const out: AnonymizedRequest = {
    id: request.id,
    medicineName: request.medicineName,
    medicineId: request.medicineId ?? null,
    quantity: request.quantity,
    status: request.status,
    radiusKm: request.radiusKm,
    city: request.city ?? request.patient?.city ?? null,
    pincode: request.pincode ?? request.patient?.pincode ?? null,
    notes: redactContactInfo(request.notes),
    hasPrescription: !!request.prescriptionId,
    prescriptionId: request.prescriptionId ?? null,
    createdAt: request.createdAt,
    expiresAt: request.expiresAt ?? null,
    responseDueAt: request.responseDueAt ?? null,
    distanceKm: opts.distanceKm ?? null,
    anonymized: !opts.revealPatient,
  }
  if (opts.revealPatient && request.patient) {
    out.patient = {
      name: request.patient.user?.name ?? '',
      phone: request.patient.user?.phone ?? null,
      address: request.patient.address ?? null,
    }
  }
  return out
}

// ---------- Orchestration (db injected; routes pass @/lib/db) ----------

export interface BroadcastResult {
  mode: 'GEO' | 'CITY' | 'PINCODE' | 'NONE'
  targetCount: number
  targets: BroadcastTargetSelection[]
  responseDueAt: Date
  notificationsCreated: number
  messaging: { attempted: number; sent: number; failed: number; configured: boolean }
}

/**
 * Select targets, persist them, notify (in-app + realtime + WhatsApp rail
 * when configured). Notification/realtime payloads are anonymized — no
 * patient name/phone. Messaging is env-gated fail-closed: when no provider
 * is configured nothing is attempted and `messaging.configured` is false;
 * a send failure never fails the broadcast (in-app notification stands).
 */
export async function broadcastMedicineRequest(
  db: any,
  request: any,
  opts: { now?: Date } = {},
): Promise<BroadcastResult> {
  const now = opts.now ?? new Date()
  const due = request.responseDueAt ? new Date(request.responseDueAt) : responseDueAt(now)

  // Origin: request geo first, then the patient's saved geo/city/pincode.
  let origin: BroadcastOrigin = {
    latitude: request.latitude,
    longitude: request.longitude,
    city: request.city,
    pincode: request.pincode,
    radiusKm: request.radiusKm,
  }
  if (!isValidGeo(origin) || !origin.city) {
    const patient = await db.patient.findUnique({
      where: { id: request.patientId },
      select: { latitude: true, longitude: true, city: true, pincode: true },
    })
    if (patient) {
      origin = {
        latitude: origin.latitude ?? patient.latitude,
        longitude: origin.longitude ?? patient.longitude,
        city: origin.city ?? patient.city,
        pincode: origin.pincode ?? patient.pincode,
        radiusKm: origin.radiusKm,
      }
    }
  }

  const pharmacies = await db.pharmacy.findMany({
    where: { verificationStatus: 'APPROVED' },
    select: {
      id: true, userId: true, name: true, city: true, pincode: true,
      latitude: true, longitude: true, rating: true,
      verificationStatus: true, serviceRadiusKm: true,
      user: { select: { phone: true, preferredLanguage: true } },
    },
  })

  const { targets, mode } = selectBroadcastTargets(pharmacies, origin)
  const byId = new Map(pharmacies.map((p: any) => [p.id, p]))

  if (targets.length) {
    await db.medicineRequestBroadcastTarget.createMany({
      data: targets.map((t) => ({
        requestId: request.id,
        pharmacyId: t.pharmacyId,
        distanceKm: t.distanceKm,
        matchType: t.matchType,
        status: 'NOTIFIED',
        notifiedAt: now,
        expiresAt: due,
      })),
      skipDuplicates: true,
    })
  }

  const notifications = targets
    .map((t) => byId.get(t.pharmacyId))
    .filter((p: any) => p?.userId)
    .map((p: any) => ({
      userId: p.userId as string,
      type: 'MEDICINE_REQUEST_CREATED',
      title: 'New Medicine Request',
      // Anonymized: medicine + quantity + area only, never patient identity.
      message: `${request.medicineName} x${request.quantity}${origin.city ? ` — ${origin.city}` : ''}. Please respond within ${RESPONSE_SLA_MINUTES} minutes.`,
      data: JSON.stringify({ requestId: request.id, medicineName: request.medicineName, quantity: request.quantity }),
    }))
  if (notifications.length) {
    await db.notification.createMany({ data: notifications })
  }

  // Realtime per targeted pharmacy (not a role-wide blast).
  for (const t of targets) {
    const p: any = byId.get(t.pharmacyId)
    if (!p?.userId) continue
    await relay({
      channel: channels.user(p.userId),
      event: events.REQUEST_NEW,
      payload: { request: anonymizeRequestForPharmacy(request, { distanceKm: t.distanceKm }) },
    })
  }

  // WhatsApp rail (env-gated, fail-closed). Template `medicine_request`
  // must be approved in the provider console / WHATSAPP_TEMPLATE_MEDICINE_REQUEST.
  const messaging = { attempted: 0, sent: 0, failed: 0, configured: isMessagingConfigured().whatsapp }
  if (messaging.configured) {
    for (const t of targets) {
      const p: any = byId.get(t.pharmacyId)
      if (!p?.user?.phone) continue
      messaging.attempted += 1
      try {
        await sendWhatsApp({
          to: p.user.phone,
          template: 'medicine_request',
          vars: { medicineName: request.medicineName, quantity: request.quantity },
          lang: p.user.preferredLanguage,
        })
        messaging.sent += 1
      } catch {
        messaging.failed += 1 // never claim sent; in-app notification stands
      }
    }
  }

  return { mode, targetCount: targets.length, targets, responseDueAt: due, notificationsCreated: notifications.length, messaging }
}

/**
 * Expiry sweep: NOTIFIED targets past their SLA deadline -> EXPIRED;
 * OPEN/RESPONDED requests past expiresAt -> EXPIRED. Called from the
 * refill-reminders cron endpoint (shared housekeeping tick) — see
 * src/app/api/v1/system/refill-reminders/route.ts.
 */
export async function expireBroadcastTargets(db: any, now: Date = new Date()): Promise<{ targetsExpired: number; requestsExpired: number }> {
  const targets = await db.medicineRequestBroadcastTarget.updateMany({
    where: { status: 'NOTIFIED', expiresAt: { lt: now } },
    data: { status: 'EXPIRED' },
  })
  const requests = await db.medicineRequest.updateMany({
    where: { status: { in: ['OPEN', 'RESPONDED'] }, expiresAt: { lt: now } },
    data: { status: 'EXPIRED' },
  })
  return { targetsExpired: targets.count, requestsExpired: requests.count }
}

/**
 * Shape a request's responses for patient/admin views: attach target
 * distance + pharmacy rating, rank eligible responses, return sorted
 * (ranked first, NOT_AVAILABLE last). Input rows are Prisma includes with
 * `pharmacy: { rating, ... }`; request.broadcastTargets may be included.
 */
export function shapeRankedResponses(request: any): any[] {
  const targetByPharmacy = new Map<string, any>(
    (request.broadcastTargets || []).map((t: any) => [t.pharmacyId, t]),
  )
  const enriched = (request.responses || []).map((r: any) => ({
    ...r,
    distanceKm: r.distanceKm ?? targetByPharmacy.get(r.pharmacyId)?.distanceKm ?? null,
    rating: r.pharmacy?.rating ?? null,
  }))
  return rankResponses(enriched, { requestCreatedAt: request.createdAt }).map(
    ({ response, rank, rankScore, breakdown }) => ({
      ...response,
      rank,
      rankScore,
      scoreBreakdown: breakdown,
    }),
  )
}

/** Broadcast summary safe for patient + pharmacy views. */
export function broadcastSummary(request: any, now: Date = new Date()): {
  targetCount: number
  respondedCount: number
  responseDueAt: Date | string | null
  slaMinutes: number
  slaBreached: boolean
} {
  const targets = request.broadcastTargets || []
  const due = request.responseDueAt ?? null
  return {
    targetCount: targets.length,
    respondedCount: targets.filter((t: any) => ['RESPONDED', 'SELECTED'].includes(t.status)).length,
    responseDueAt: due,
    slaMinutes: RESPONSE_SLA_MINUTES,
    slaBreached: !!due && now.getTime() > new Date(due).getTime() && (request.responses || []).length === 0,
  }
}
