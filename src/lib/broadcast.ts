// Radius broadcast for medicine requests (product-60d, worker D).
//
// Pure selection/ranking/anonymization helpers (unit-tested, no DB import)
// + db-injected orchestration used by the medicine-request routes.
//
// Radius semantics (owner 2027-01-01): minimum/default 50 km; the patient
// may widen to 100 / 200 / 500 km or INDIA_RADIUS_KM (10000, the
// "Poora India" sentinel — every APPROVED pharmacy). Legacy rows with a
// smaller stored radius are read as 50 km (normalizeRadiusKm).
//
// Selection contract (selectBroadcastTargets):
//   - Only APPROVED (verified) pharmacies are ever targeted.
//   - With patient/request geo: nearest pharmacies by haversine distance,
//     within the request radius first (max 50 targets; max 100 for
//     India). The fill cap IS the radius — never beyond what the patient
//     chose. If fewer than 10 are inside, same-city pharmacies with no
//     geo on file fill up to 10 (matchType CITY, distance null). India
//     also includes no-geo pharmacies (matchType INDIA).
//   - Without geo: India => every APPROVED pharmacy (max 100). Otherwise
//     same-city match (case-insensitive), else same pincode prefix
//     (first 3 digits, matchType PINCODE), else NO targets: an anonymized
//     request with zero targets stays OPEN and the patient is told no
//     nearby verified pharmacy was found (broadcast.targetCount === 0).
//   - Parchi feed: beyond broadcast targets, any APPROVED pharmacy inside
//     the request radius may see/respond to an OPEN request
//     (pharmacyFeedEligibility) — the feed is the common point where
//     patient parchis land; broadcast targets only drive notifications.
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
export const BROADCAST_MAX_TARGETS = 50
export const BROADCAST_MAX_TARGETS_INDIA = 100
export const MIN_RADIUS_KM = 50
export const DEFAULT_RADIUS_KM = 50
/** "Poora India" sentinel radius: every APPROVED pharmacy is in range. */
export const INDIA_RADIUS_KM = 10000
export const RADIUS_OPTIONS_KM = [50, 100, 200, 500, INDIA_RADIUS_KM] as const
export const RESPONSE_SLA_MINUTES = 30

/** Clamp any client/legacy radius into 50..10000 (default 50). */
export function normalizeRadiusKm(value?: number | null, fallback: number = DEFAULT_RADIUS_KM): number {
  const n = value == null ? NaN : Number(value)
  if (!Number.isFinite(n)) return Math.min(Math.max(Math.round(fallback), MIN_RADIUS_KM), INDIA_RADIUS_KM)
  return Math.min(Math.max(Math.round(n), MIN_RADIUS_KM), INDIA_RADIUS_KM)
}

export function isIndiaRadius(radiusKm?: number | null): boolean {
  return normalizeRadiusKm(radiusKm) >= INDIA_RADIUS_KM
}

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
  matchType: 'GEO' | 'CITY' | 'PINCODE' | 'INDIA'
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
): { targets: BroadcastTargetSelection[]; mode: 'GEO' | 'CITY' | 'PINCODE' | 'INDIA' | 'NONE' } {
  const min = opts.min ?? BROADCAST_MIN_TARGETS
  const radiusKm = normalizeRadiusKm(origin.radiusKm)
  const india = radiusKm >= INDIA_RADIUS_KM
  const max = opts.max ?? (india ? BROADCAST_MAX_TARGETS_INDIA : BROADCAST_MAX_TARGETS)
  const verified = (pharmacies || []).filter(
    (p) => p && p.id && (!p.verificationStatus || p.verificationStatus === 'APPROVED'),
  )
  const byRating = (a: BroadcastPharmacy, b: BroadcastPharmacy) =>
    (b.rating || 0) - (a.rating || 0)

  if (isValidGeo(origin)) {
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
    // 1) Inside the requested radius, nearest first, up to max. The
    //    fill cap is the radius itself — never beyond the patient's pick.
    for (const { p, distanceKm } of withDistance) {
      if (distanceKm <= radiusKm) {
        push({ pharmacyId: p.id, distanceKm: round2(distanceKm), matchType: india ? 'INDIA' : 'GEO' })
      }
    }
    if (india) {
      // 2-India) Poora India: every remaining APPROVED pharmacy, geo or
      //    not (distance when known), rating order for the no-geo rest.
      for (const { p, distanceKm } of withDistance) {
        push({ pharmacyId: p.id, distanceKm: round2(distanceKm), matchType: 'INDIA' })
      }
      for (const p of verified.filter((x) => !isValidGeo(x)).sort(byRating)) {
        push({ pharmacyId: p.id, distanceKm: null, matchType: 'INDIA' })
      }
      return { targets, mode: targets.length ? 'INDIA' : 'NONE' }
    }
    // 2) Still short of min: same-city pharmacies without geo on file.
    if (targets.length < min && normCity(origin.city)) {
      for (const p of verified.filter((x) => !isValidGeo(x) && normCity(x.city) === normCity(origin.city)).sort(byRating)) {
        if (targets.length >= min) break
        push({ pharmacyId: p.id, distanceKm: null, matchType: 'CITY' })
      }
    }
    return { targets, mode: targets.length ? 'GEO' : 'NONE' }
  }

  // No geo + India: every APPROVED pharmacy (rating order, max 100).
  if (india) {
    const targets = [...verified].sort(byRating).slice(0, max)
      .map((p) => ({ pharmacyId: p.id, distanceKm: null, matchType: 'INDIA' as const }))
    return { targets, mode: targets.length ? 'INDIA' : 'NONE' }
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

// ---------- Parchi feed eligibility (pure) ----------

export interface FeedEligibility {
  eligible: boolean
  distanceKm: number | null
  via: 'INDIA' | 'GEO' | 'PINCODE' | null
}

/**
 * May this pharmacy see/respond to this request in the parchi feed
 * (beyond being broadcast-targeted or having already responded)?
 * OPEN/RESPONDED + unexpired only; India radius admits every APPROVED
 * pharmacy; with geo on both sides the haversine distance must be
 * within the (min-50) radius; without geo the pincode prefix (first 3
 * digits) must match. Patient identity stays anonymized regardless —
 * this only gates visibility of the anonymized request + parchi photo.
 */
export function pharmacyFeedEligibility(
  request: {
    status?: string | null
    radiusKm?: number | null
    latitude?: number | null
    longitude?: number | null
    pincode?: string | null
    expiresAt?: Date | string | null
  },
  pharmacy: BroadcastPharmacy,
  now: Date = new Date(),
): FeedEligibility {
  const no: FeedEligibility = { eligible: false, distanceKm: null, via: null }
  if (!pharmacy?.id) return no
  if (pharmacy.verificationStatus && pharmacy.verificationStatus !== 'APPROVED') return no
  if (!QUOTEABLE_REQUEST_STATUSES.includes(request.status as never)) return no
  if (request.expiresAt && new Date(request.expiresAt).getTime() <= now.getTime()) return no
  const radiusKm = normalizeRadiusKm(request.radiusKm)
  const bothGeo = isValidGeo(request) && isValidGeo(pharmacy)
  const distanceKm = bothGeo ? round2(haversineKm(request, pharmacy)) : null
  if (radiusKm >= INDIA_RADIUS_KM) return { eligible: true, distanceKm, via: 'INDIA' }
  if (bothGeo) {
    return distanceKm != null && distanceKm <= radiusKm
      ? { eligible: true, distanceKm, via: 'GEO' }
      : { eligible: false, distanceKm, via: null }
  }
  const reqPin = pinPrefix(request.pincode)
  if (reqPin.length === 3 && pinPrefix(pharmacy.pincode) === reqPin) {
    return { eligible: true, distanceKm: null, via: 'PINCODE' }
  }
  return no
}

/**
 * Storage object key inside a stored Prescription.documentUrl, across
 * the shapes this app writes: the durable serve URL
 * (/api/v1/uploads/prescription?bucket=prescriptions&path=<key>), a
 * Supabase signed URL (.../object/sign/prescriptions/<key>?token=), and
 * an S3/Backblaze presigned URL (https://endpoint/<bucket>/<key>?X-Amz-…)
 * where the key is "<userId>/<file>". Null when nothing safe is found.
 */
export function extractPrescriptionStoragePath(documentUrl?: string | null): string | null {
  if (!documentUrl) return null
  const v = documentUrl.trim()
  if (!v || v.includes('..')) return null
  try {
    const url = new URL(v, 'https://swasth.local')
    const pathParam = url.searchParams.get('path')
    if (pathParam && !pathParam.includes('..')) return pathParam
    const segments = url.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s))
    const bucketIdx = segments.lastIndexOf('prescriptions')
    if (bucketIdx >= 0 && segments.length > bucketIdx + 1) {
      return segments.slice(bucketIdx + 1).join('/')
    }
    // S3-style: /<physical-bucket>/<userId>/<file> — key is the last two.
    if (segments.length >= 3 && /\.(jpe?g|png|webp|pdf)$/i.test(segments[segments.length - 1])) {
      return segments.slice(-2).join('/')
    }
    return null
  } catch {
    return null
  }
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
  /** Eligibility-gated parchi photo serve URL (feed/detail only). */
  prescriptionPhotoUrl: string | null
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
  opts: { distanceKm?: number | null; revealPatient?: boolean; prescriptionPhotoUrl?: string | null } = {},
): AnonymizedRequest {
  const out: AnonymizedRequest = {
    id: request.id,
    medicineName: request.medicineName,
    medicineId: request.medicineId ?? null,
    quantity: request.quantity,
    status: request.status,
    radiusKm: normalizeRadiusKm(request.radiusKm),
    city: request.city ?? request.patient?.city ?? null,
    pincode: request.pincode ?? request.patient?.pincode ?? null,
    notes: redactContactInfo(request.notes),
    hasPrescription: !!request.prescriptionId,
    prescriptionId: request.prescriptionId ?? null,
    prescriptionPhotoUrl: request.prescriptionId ? (opts.prescriptionPhotoUrl ?? null) : null,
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
  mode: 'GEO' | 'CITY' | 'PINCODE' | 'INDIA' | 'NONE'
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

// ---------- HIGH-16 fail-closed quote/select guards ----------
// A request is quotable ONLY after patient OTP consent moved it out of
// PENDING_CONSENT into OPEN (assisted verify) / RESPONDED. Any other or
// unknown status (PENDING_CONSENT, SELECTED, CONVERTED, EXPIRED,
// CANCELLED, garbage) blocks quoting — allowlist, never denylist.
export const QUOTEABLE_REQUEST_STATUSES = ['OPEN', 'RESPONDED'] as const
export const SELECTABLE_RESPONSE_STATUSES = ['AVAILABLE', 'PARTIALLY_AVAILABLE', 'CAN_SOURCE'] as const
export const RESPONSE_STATUSES = [...SELECTABLE_RESPONSE_STATUSES, 'NOT_AVAILABLE'] as const

export type BroadcastGuardResult =
  | { ok: true }
  | { ok: false; code: string; message: string }

const guardFail = (code: string, message: string): BroadcastGuardResult => ({ ok: false, code, message })

export function quoteBlockReason(
  request: { status?: string | null; expiresAt?: Date | string | null },
  now: Date = new Date(),
): BroadcastGuardResult {
  if (!QUOTEABLE_REQUEST_STATUSES.includes(request.status as never)) {
    return guardFail(
      request.status === 'PENDING_CONSENT' ? 'CONSENT_PENDING' : 'REQUEST_NOT_QUOTABLE',
      request.status === 'PENDING_CONSENT'
        ? 'Patient consent is still pending; this request cannot be quoted yet'
        : `Request is ${(request.status || 'unknown').toLowerCase()} and no longer accepts responses`,
    )
  }
  if (request.expiresAt && new Date(request.expiresAt).getTime() <= now.getTime()) {
    return guardFail('REQUEST_EXPIRED', 'This medicine request has expired')
  }
  return { ok: true }
}

export interface ValidatedQuote {
  status: string
  quantity: number | null
  pricePaise: bigint | null
  expiresAt: Date
}

/** Validate a pharmacy quote. Available-ish quotes MUST carry a positive
 * integer quantity and a positive integer-paise price; negative/zero/
 * fractional values are rejected, never stored. NOT_AVAILABLE carries no
 * price/quantity (stored null so it can never rank or be selected as a
 * priced quote). A supplied expiresAt must be in the future (≤7 days). */
export function validateQuoteInput(
  input: { status?: unknown; quantity?: unknown; price?: unknown; expiresAt?: unknown },
  now: Date = new Date(),
): { ok: true; quote: ValidatedQuote } | { ok: false; code: string; message: string } {
  const status = typeof input.status === 'string' ? input.status : ''
  if (!RESPONSE_STATUSES.includes(status as any)) {
    return { ok: false, code: 'INVALID_STATUS', message: 'status must be one of: AVAILABLE, PARTIALLY_AVAILABLE, CAN_SOURCE, NOT_AVAILABLE' }
  }
  const hasQty = input.quantity != null && input.quantity !== ''
  const hasPrice = input.price != null && input.price !== ''
  const qty = hasQty ? Number(input.quantity) : null
  const price = hasPrice ? Number(input.price) : null
  if (hasQty && (!Number.isSafeInteger(qty) || (qty as number) < 1 || (qty as number) > 999)) {
    return { ok: false, code: 'INVALID_QUANTITY', message: 'quantity must be a positive integer (1-999)' }
  }
  if (hasPrice && (!Number.isSafeInteger(price) || (price as number) < 1)) {
    return { ok: false, code: 'INVALID_PRICE', message: 'price must be a positive integer amount in paise' }
  }
  let expiresAt = new Date(now.getTime() + 6 * 60 * 60 * 1000)
  if (input.expiresAt != null && input.expiresAt !== '') {
    const parsed = new Date(input.expiresAt as any)
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= now.getTime()) {
      return { ok: false, code: 'INVALID_EXPIRY', message: 'expiresAt must be in the future' }
    }
    if (parsed.getTime() > now.getTime() + 7 * 24 * 60 * 60 * 1000) {
      return { ok: false, code: 'INVALID_EXPIRY', message: 'expiresAt must be within 7 days' }
    }
    expiresAt = parsed
  }
  if (status === 'NOT_AVAILABLE') {
    return { ok: true, quote: { status, quantity: null, pricePaise: null, expiresAt } }
  }
  if (!hasQty) return { ok: false, code: 'QUANTITY_REQUIRED', message: 'quantity is required for an available quote' }
  if (!hasPrice) return { ok: false, code: 'PRICE_REQUIRED', message: 'price is required for an available quote' }
  return { ok: true, quote: { status, quantity: qty, pricePaise: BigInt(price as number), expiresAt } }
}

/** Selection guard: single selection only. Once a response is selected
 * (request SELECTED/CONVERTED) a DIFFERENT response can never be selected
 * — that is what previously revealed the patient phone to pharmacy after
 * pharmacy. Re-selecting the SAME response is an idempotent no-op
 * (alreadySelected=true; caller must not re-notify/re-reveal). Only a
 * valid, unexpired, positively-priced available-ish response qualifies. */
export function selectBlockReason(
  args: {
    requestStatus?: string | null
    requestExpiresAt?: Date | string | null
    response: {
      id: string
      status?: string | null
      quantity?: number | null
      price?: bigint | number | null
      expiresAt?: Date | string | null
      selected?: boolean | null
    }
    selectedResponseId?: string | null
  },
  now: Date = new Date(),
): BroadcastGuardResult & { alreadySelected?: boolean } {
  const { response } = args
  if (args.selectedResponseId && args.selectedResponseId === response.id && response.selected) {
    return { ok: true, alreadySelected: true }
  }
  if (args.selectedResponseId || ['SELECTED', 'CONVERTED'].includes(args.requestStatus || '')) {
    return guardFail('ALREADY_SELECTED', 'A pharmacy has already been selected for this request and cannot be changed')
  }
  if (!QUOTEABLE_REQUEST_STATUSES.includes(args.requestStatus as any)) {
    return guardFail(
      args.requestStatus === 'PENDING_CONSENT' ? 'CONSENT_PENDING' : 'REQUEST_NOT_SELECTABLE',
      args.requestStatus === 'PENDING_CONSENT'
        ? 'Patient consent is still pending; no pharmacy can be selected yet'
        : `Request is ${(args.requestStatus || 'unknown').toLowerCase()} and cannot be selected`,
    )
  }
  if (args.requestExpiresAt && new Date(args.requestExpiresAt).getTime() <= now.getTime()) {
    return guardFail('REQUEST_EXPIRED', 'This medicine request has expired')
  }
  if (!SELECTABLE_RESPONSE_STATUSES.includes(response.status as any)) {
    return guardFail('RESPONSE_NOT_AVAILABLE', 'Only an available pharmacy response can be selected')
  }
  if (response.expiresAt && new Date(response.expiresAt).getTime() <= now.getTime()) {
    return guardFail('RESPONSE_EXPIRED', 'This pharmacy quote has expired')
  }
  const price = response.price == null ? null : BigInt(response.price as any)
  if (price == null || price < 1n || !response.quantity || response.quantity < 1) {
    return guardFail('RESPONSE_INVALID_QUOTE', 'This pharmacy quote has no valid price/quantity and cannot be selected')
  }
  return { ok: true }
}

/** Patient contact reveal: ONLY the single selected pharmacy, only after
 * selection. Legacy rows with multiple selected responses reveal to
 * nobody (fail closed) instead of to every selected pharmacy. */
export function canRevealPatientToPharmacy(
  request: { status?: string | null; responses?: Array<{ pharmacyId: string; selected?: boolean | null }> | null },
  pharmacyId: string,
): boolean {
  if (!['SELECTED', 'CONVERTED'].includes(request.status || '')) return false
  const selected = (request.responses || []).filter((r) => r.selected)
  return selected.length === 1 && selected[0].pharmacyId === pharmacyId
}
