// Delivery partner assignment algorithm (90-day, partition C). Pure and
// unit-tested: no DB import. The API layer loads partner profiles +
// active-delivery counts and feeds candidates in; this module decides.
//
// Ranking contract (rankPartners):
//   Eligibility (hard exclusions, each with a machine-readable reason):
//     - partner account inactive, or not marked available
//     - stale location: last GPS ping older than staleAfterMinutes
//       (default 15) or missing/invalid coordinates — a partner we
//       cannot locate cannot be "nearest", and silently assigning to a
//       phone that has been off for hours strands the parcel
//     - load cap: activeDeliveries >= maxActiveDeliveries (partner's
//       own cap, else the default 3)
//     - outside service radius: distance to pickup > min(partner
//       serviceRadiusKm, maxRadiusKm) when the pickup has geo
//   Score (lower is better), in "effective km":
//     distanceKm + loadPenaltyKm * activeDeliveries
//                - ratingBonusKm * max(0, rating - 3.5)
//   i.e. each parcel already in hand costs ~1.5 km of nearness, and a
//   well-rated partner (5.0) gets up to 0.75 km of credit. Ties break
//   by higher rating, then fewer active deliveries, then partnerId —
//   deterministic for tests and audits.
//   Without pickup geo, distance is unknown for everyone: ranking
//   falls back to load, then rating (score = load penalty - bonus).

import { haversineKm, type GeoPoint } from '@/lib/broadcast'

export interface PartnerCandidate extends GeoPoint {
  partnerId: string
  name?: string | null
  phone?: string | null
  active?: boolean | null
  available?: boolean | null
  locationUpdatedAt?: Date | string | number | null
  activeDeliveries?: number | null
  maxActiveDeliveries?: number | null
  rating?: number | null
  ratingCount?: number | null
  serviceRadiusKm?: number | null
}

export interface AssignmentOptions {
  now?: Date | number
  staleAfterMinutes?: number
  defaultMaxActiveDeliveries?: number
  maxRadiusKm?: number
  loadPenaltyKm?: number
  ratingBonusKm?: number
}

export type ExclusionReason =
  | 'INACTIVE'
  | 'UNAVAILABLE'
  | 'STALE_LOCATION'
  | 'LOAD_CAP'
  | 'OUT_OF_RADIUS'

export interface RankedPartner {
  partnerId: string
  distanceKm: number | null
  activeDeliveries: number
  rating: number
  score: number
  etaMinutes: number | null
}

export interface ExcludedPartner {
  partnerId: string
  reason: ExclusionReason
  distanceKm: number | null
}

export const DEFAULT_STALE_AFTER_MINUTES = 15
export const DEFAULT_MAX_ACTIVE_DELIVERIES = 3
export const DEFAULT_ASSIGN_RADIUS_KM = 15
export const LOAD_PENALTY_KM = 1.5
export const RATING_BONUS_KM = 0.5

function toMs(value: Date | string | number | null | undefined): number | null {
  if (value == null) return null
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isFinite(ms) ? ms : null
}

function hasGeo(p: GeoPoint): boolean {
  return (
    typeof p.latitude === 'number' &&
    typeof p.longitude === 'number' &&
    Number.isFinite(p.latitude) &&
    Number.isFinite(p.longitude) &&
    Math.abs(p.latitude) <= 90 &&
    Math.abs(p.longitude) <= 180 &&
    !(p.latitude === 0 && p.longitude === 0)
  )
}

/**
 * Rough ETA in minutes for a road leg: straight-line km inflated by a
 * 1.3 road factor at an average rural riding speed (default 22 km/h),
 * plus fixed pickup/handover minutes. Null when distance is unknown —
 * we never invent an ETA.
 */
export function estimateEtaMinutes(
  distanceKm: number | null | undefined,
  opts: { speedKmh?: number; fixedMinutes?: number; roadFactor?: number } = {},
): number | null {
  if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm < 0) return null
  const speed = opts.speedKmh && opts.speedKmh > 0 ? opts.speedKmh : 22
  const roadFactor = opts.roadFactor && opts.roadFactor >= 1 ? opts.roadFactor : 1.3
  const fixed = opts.fixedMinutes ?? 5
  return Math.max(1, Math.round(((distanceKm * roadFactor) / speed) * 60 + fixed))
}

export function rankPartners(
  candidates: PartnerCandidate[],
  pickup: GeoPoint,
  opts: AssignmentOptions = {},
): { ranked: RankedPartner[]; excluded: ExcludedPartner[] } {
  const nowMs = toMs(opts.now ?? Date.now()) ?? Date.now()
  const staleMs = (opts.staleAfterMinutes ?? DEFAULT_STALE_AFTER_MINUTES) * 60_000
  const defaultCap = opts.defaultMaxActiveDeliveries ?? DEFAULT_MAX_ACTIVE_DELIVERIES
  const maxRadiusKm = opts.maxRadiusKm ?? DEFAULT_ASSIGN_RADIUS_KM
  const loadPenalty = opts.loadPenaltyKm ?? LOAD_PENALTY_KM
  const ratingBonus = opts.ratingBonusKm ?? RATING_BONUS_KM
  const pickupHasGeo = hasGeo(pickup)

  const ranked: RankedPartner[] = []
  const excluded: ExcludedPartner[] = []

  for (const c of candidates || []) {
    if (!c || !c.partnerId) continue
    const distanceKm = pickupHasGeo && hasGeo(c) ? haversineKm(pickup, c) : null
    const activeDeliveries = Math.max(0, Math.trunc(c.activeDeliveries ?? 0))
    const rating = typeof c.rating === 'number' && Number.isFinite(c.rating) ? c.rating : 0

    if (c.active === false) {
      excluded.push({ partnerId: c.partnerId, reason: 'INACTIVE', distanceKm })
      continue
    }
    if (c.available !== true) {
      excluded.push({ partnerId: c.partnerId, reason: 'UNAVAILABLE', distanceKm })
      continue
    }
    // Location freshness is required even without pickup geo: an
    // available partner whose phone stopped pinging is not assignable.
    const locMs = toMs(c.locationUpdatedAt)
    if (!hasGeo(c) || locMs == null || nowMs - locMs > staleMs || locMs - nowMs > staleMs) {
      excluded.push({ partnerId: c.partnerId, reason: 'STALE_LOCATION', distanceKm })
      continue
    }
    const cap = c.maxActiveDeliveries != null && c.maxActiveDeliveries > 0
      ? Math.trunc(c.maxActiveDeliveries)
      : defaultCap
    if (activeDeliveries >= cap) {
      excluded.push({ partnerId: c.partnerId, reason: 'LOAD_CAP', distanceKm })
      continue
    }
    if (distanceKm != null) {
      const radius = Math.min(
        c.serviceRadiusKm != null && c.serviceRadiusKm > 0 ? c.serviceRadiusKm : maxRadiusKm,
        maxRadiusKm,
      )
      if (distanceKm > radius) {
        excluded.push({ partnerId: c.partnerId, reason: 'OUT_OF_RADIUS', distanceKm })
        continue
      }
    }

    const score =
      (distanceKm ?? 0) +
      loadPenalty * activeDeliveries -
      ratingBonus * Math.max(0, rating - 3.5)
    ranked.push({
      partnerId: c.partnerId,
      distanceKm: distanceKm == null ? null : Math.round(distanceKm * 100) / 100,
      activeDeliveries,
      rating,
      score: Math.round(score * 1000) / 1000,
      etaMinutes: estimateEtaMinutes(distanceKm),
    })
  }

  ranked.sort(
    (a, b) =>
      a.score - b.score ||
      b.rating - a.rating ||
      a.activeDeliveries - b.activeDeliveries ||
      a.partnerId.localeCompare(b.partnerId),
  )
  return { ranked, excluded }
}

/** Best assignable partner, or null when nobody is eligible (fail closed). */
export function pickPartner(
  candidates: PartnerCandidate[],
  pickup: GeoPoint,
  opts: AssignmentOptions = {},
): RankedPartner | null {
  return rankPartners(candidates, pickup, opts).ranked[0] ?? null
}
