// Server orchestration for delivery ops + verified reviews (90-day,
// partition C). Routes stay thin; DB work that spans models lives here.
//
// SCHEMA-PENDING CONTRACT: DeliveryPartnerProfile, DeliveryPayout,
// CodReconciliation and the new Delivery/Review columns are specified
// in ~/workspace/ruralapp-90d-parts/C-delivery.md and coded against
// here via `dbx` (any-cast) so the tree typechecks before the
// integrator applies the Prisma additions + `prisma generate`.
// Until then those calls throw at runtime; every entry point below
// either fails closed with a SCHEMA_PENDING error the route maps to
// 503, or (for post-delivery ledger writes) logs and lets the core
// delivery flow complete — a missing ledger table must never block a
// patient receiving medicine, and the ledger write is idempotent
// (unique deliveryId) so it can be backfilled after migration.

import { db } from '@/lib/db'
import { haversineKm } from '@/lib/broadcast'
import { rankPartners, type PartnerCandidate, type RankedPartner, type ExcludedPartner } from '@/lib/delivery-assignment'
import { ACTIVE_DELIVERY_STATUSES } from '@/lib/delivery-state'
import {
  computePayout,
  initialCodStatus,
  payoutConfigFromEnv,
  periodKey,
} from '@/lib/delivery-payout'
import { bayesianAverage, reviewPriorFromEnv } from '@/lib/reviews'
import { log } from '@/lib/logger'

export const dbx = db as any

export class SchemaPendingError extends Error {
  readonly code = 'SCHEMA_PENDING'
  constructor(what: string) {
    super(`${what} requires the pending Prisma additions (see ruralapp-90d-parts/C-delivery.md)`)
    this.name = 'SchemaPendingError'
  }
}

/** True when a Prisma error means "table/column not migrated yet". */
export function isSchemaPendingError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null
  if (!e) return false
  // P2021 table does not exist, P2022 column does not exist,
  // P2025/P2010 raw variants; also client-side "Unknown argument/field"
  // when the generated client predates the schema additions.
  if (e.code === 'P2021' || e.code === 'P2022') return true
  const msg = String(e.message || '')
  return /Unknown (argument|field)|does not exist in the current database|relation .* does not exist/i.test(msg)
}

async function schemaGuard<T>(what: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (isSchemaPendingError(err)) throw new SchemaPendingError(what)
    throw err
  }
}

// ---------- Partner candidates + assignment ----------

export async function loadPartnerCandidates(): Promise<PartnerCandidate[]> {
  const profiles: any[] = await schemaGuard('Delivery partner profiles', () =>
    dbx.deliveryPartnerProfile.findMany({
      where: { available: true },
      include: { user: { select: { id: true, name: true, phone: true, active: true, role: true } } },
      take: 200,
    }),
  )
  const partnerIds = profiles.map((p: any) => p.userId)
  const activeCounts = partnerIds.length
    ? await db.delivery.groupBy({
        by: ['partnerId'],
        where: { partnerId: { in: partnerIds }, status: { in: [...ACTIVE_DELIVERY_STATUSES] } },
        _count: { _all: true },
      })
    : []
  const countByPartner = new Map<string, number>(
    activeCounts.map((r: any) => [r.partnerId as string, r._count._all as number]),
  )
  return profiles
    .filter((p: any) => p.user?.role === 'DELIVERY_PARTNER')
    .map((p: any) => ({
      partnerId: p.userId,
      name: p.user?.name ?? null,
      phone: p.user?.phone ?? null,
      active: p.user?.active ?? false,
      available: p.available,
      latitude: p.latitude,
      longitude: p.longitude,
      locationUpdatedAt: p.locationUpdatedAt,
      activeDeliveries: countByPartner.get(p.userId) ?? 0,
      maxActiveDeliveries: p.maxActiveDeliveries,
      rating: p.rating,
      ratingCount: p.ratingCount,
      serviceRadiusKm: p.serviceRadiusKm,
    }))
}

export interface AutoAssignResult {
  ranked: RankedPartner[]
  excluded: ExcludedPartner[]
  chosen: (RankedPartner & { name: string | null; phone: string | null }) | null
}

/** Rank eligible partners for a pickup point; does not mutate anything. */
export async function rankPartnersForPickup(pickup: {
  latitude?: number | null
  longitude?: number | null
}): Promise<AutoAssignResult> {
  const candidates = await loadPartnerCandidates()
  const { ranked, excluded } = rankPartners(candidates, pickup, {
    staleAfterMinutes: Number(process.env.DELIVERY_LOCATION_STALE_MIN) || undefined,
    defaultMaxActiveDeliveries: Number(process.env.DELIVERY_MAX_ACTIVE) || undefined,
    maxRadiusKm: Number(process.env.DELIVERY_ASSIGN_RADIUS_KM) || undefined,
  })
  const top = ranked[0]
  const chosenCandidate = top ? candidates.find((c) => c.partnerId === top.partnerId) : undefined
  return {
    ranked,
    excluded,
    chosen: top
      ? { ...top, name: chosenCandidate?.name ?? null, phone: chosenCandidate?.phone ?? null }
      : null,
  }
}

// ---------- Payout + COD ledger (post-delivery, idempotent) ----------

/**
 * Record the payout + COD reconciliation rows for a delivered order.
 * Idempotent on deliveryId (unique) — safe to call again for backfill.
 * Never throws for schema-pending: returns { recorded: false } so the
 * DELIVERED transition stands; the caller audit-logs the deferral.
 */
export async function recordDeliveryLedger(input: {
  deliveryId: string
  orderId: string
  partnerId: string | null
  pharmacyGeo: { latitude?: number | null; longitude?: number | null }
  patientGeo: { latitude?: number | null; longitude?: number | null }
  isCod: boolean
  codExpectedPaise: bigint | null
  codCollectedPaise: bigint | null
}): Promise<{ recorded: boolean; payoutTotalPaise: bigint | null; reason?: string }> {
  if (!input.partnerId) return { recorded: false, payoutTotalPaise: null, reason: 'NO_PARTNER' }
  const rawDistance = haversineKm(input.pharmacyGeo, input.patientGeo)
  const distanceKm = Number.isFinite(rawDistance) ? Math.round(rawDistance * 100) / 100 : null
  const payout = computePayout(
    { distanceKm, isCod: input.isCod, codCollectedPaise: input.codCollectedPaise },
    payoutConfigFromEnv(),
  )
  try {
    await dbx.$transaction(async (tx: any) => {
      await tx.deliveryPayout.upsert({
        where: { deliveryId: input.deliveryId },
        create: {
          deliveryId: input.deliveryId,
          orderId: input.orderId,
          partnerId: input.partnerId,
          baseFeePaise: payout.baseFeePaise,
          distanceFeePaise: payout.distanceFeePaise,
          codHandlingPaise: payout.codHandlingPaise,
          totalPaise: payout.totalPaise,
          distanceKm: payout.distanceKm,
          status: 'PENDING',
          periodKey: periodKey(),
        },
        update: {}, // already recorded — ledger rows are immutable
      })
      if (input.isCod && input.codExpectedPaise != null) {
        const collected = input.codCollectedPaise ?? 0n
        await tx.codReconciliation.upsert({
          where: { deliveryId: input.deliveryId },
          create: {
            deliveryId: input.deliveryId,
            orderId: input.orderId,
            partnerId: input.partnerId,
            expectedPaise: input.codExpectedPaise,
            collectedPaise: collected,
            depositedPaise: 0n,
            status: initialCodStatus(input.codExpectedPaise, collected),
          },
          update: {},
        })
      }
      // Snapshot distance/eta inputs on the delivery row itself.
      await tx.delivery.update({
        where: { id: input.deliveryId },
        data: { distanceKm, deliveredAt: new Date() },
      }).catch(() => undefined)
    })
    return { recorded: true, payoutTotalPaise: payout.totalPaise }
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return { recorded: false, payoutTotalPaise: payout.totalPaise, reason: 'SCHEMA_PENDING' }
    }
    log.error({ msg: '[delivery-ops] ledger record failed:', err: err })
    return { recorded: false, payoutTotalPaise: payout.totalPaise, reason: 'LEDGER_ERROR' }
  }
}

// ---------- Rating aggregation ----------

/**
 * Recompute a target's denormalized rating from APPROVED, visible
 * reviews using the bayesian average; also stores ratingCount.
 * DELIVERY targets update the partner profile (when present).
 * Pre-migration (no moderationStatus/ratingCount columns) this falls
 * back to hidden=false aggregation and rating-only update.
 */
export async function recomputeTargetRating(targetType: string, targetId: string): Promise<void> {
  let sum = 0
  let count = 0
  try {
    const agg = await dbx.review.aggregate({
      where: { targetType, targetId, hidden: false, moderationStatus: 'APPROVED' },
      _sum: { rating: true },
      _count: { _all: true },
    })
    sum = agg._sum.rating ?? 0
    count = agg._count._all ?? 0
  } catch (err) {
    if (!isSchemaPendingError(err)) throw err
    const agg = await db.review.aggregate({
      where: { targetType, targetId, hidden: false },
      _sum: { rating: true },
      _count: { _all: true },
    })
    sum = agg._sum.rating ?? 0
    count = agg._count._all ?? 0
  }
  const rating = count === 0 ? 0 : bayesianAverage(sum, count, reviewPriorFromEnv())
  const data: Record<string, unknown> = { rating }
  const update = async (model: any, where: Record<string, unknown>) => {
    try {
      await model.update({ where, data: { ...data, ratingCount: count } })
    } catch (err) {
      if (!isSchemaPendingError(err)) throw err
      await model.update({ where, data }).catch(() => undefined)
    }
  }
  if (targetType === 'PHARMACY') await update(dbx.pharmacy, { id: targetId })
  else if (targetType === 'DOCTOR') await update(dbx.doctor, { id: targetId })
  else if (targetType === 'LAB') await update(dbx.lab, { id: targetId })
  else if (targetType === 'DELIVERY') {
    // Partner profile may not exist yet for legacy partners — rating
    // then lives only in the review aggregate, which is fine.
    await dbx.deliveryPartnerProfile
      .update({ where: { userId: targetId }, data: { rating, ratingCount: count } })
      .catch(() => undefined)
  }
}

/** BigInt-safe JSON number for paise amounts within safe-integer range. */
export function paiseNumber(value: bigint | number | null | undefined): number {
  return value == null ? 0 : Number(value)
}
