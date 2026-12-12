// Server-side domain-event pipeline (60-day phase, Worker E).
//
// Writes typed, privacy-safe events into the existing `DomainEvent`
// table (prisma/schema.prisma — no schema change needed). The admin
// funnel (GET /api/v1/admin/stats) reads these counts back.
//
// PRIVACY CONTRACT — read before adding an event or a metadata key:
//   * NO PHI ever: no medicine names, diagnoses, prescription contents,
//     patient names, phone numbers, addresses, pincodes, free-text
//     notes, search query strings, or file names.
//   * Only ids (aggregateId / actorId) + coarse, enumerated metadata
//     from the allowlist below (statuses, counts, buckets, roles).
//   * Search events record that a search happened + result-count bucket,
//     never the query text (a query can itself be health information).
//   * Metadata keys not in ALLOWED_METADATA_KEYS are dropped silently;
//     string values are truncated. Adding a key requires the same
//     no-PHI review as adding an event type.
//
// RELIABILITY CONTRACT: emitEvent NEVER throws into the request path
// and is fire-and-forget safe (`void emitEvent(...)`). Analytics must
// never fail an order/payment/request. Failures are logged once-line.

import { db } from '@/lib/db'
import { log } from '@/lib/logger'

export const ANALYTICS_EVENTS = [
  'search_performed',
  'request_created',
  'response_received',
  'response_selected',
  'order_created',
  'payment_paid',
  'payment_failed',
  'order_delivered',
  'order_cancelled',
  'prescription_uploaded',
  'refill_due',
  'support_created',
  'subscription_created',
  'subscription_paid',
] as const

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number]

export type AggregateType =
  | 'search'
  | 'medicine_request'
  | 'pharmacy_response'
  | 'order'
  | 'payment'
  | 'prescription'
  | 'support_ticket'
  | 'subscription'
  | 'patient'

/** Coarse metadata only. Every key here is enumerated/bucketed, never free text from a user. */
export const ALLOWED_METADATA_KEYS = new Set([
  'status', // enumerated status string, e.g. DELIVERED
  'fromStatus',
  'toStatus',
  'role', // actor role enum
  'method', // payment method enum (UPI/CARD/COD/…)
  'plan', // subscription plan enum
  'paymentCycle', // MONTHLY/YEARLY
  'fulfilmentType', // DELIVERY/PICKUP
  'itemCount',
  'resultCountBucket', // '0' | '1-5' | '6-20' | '21+'
  'radiusKm',
  'amountBucketPaise', // bucketed, never exact amount linked to a patient
  'source', // enumerated surface, e.g. 'web'
])

export type AnalyticsMetadata = Record<string, string | number | boolean>

export interface EmitEventInput {
  event: AnalyticsEvent
  aggregateType: AggregateType
  /** Id of the aggregate (order/request/ticket id…). For searches use the actor id or 'anonymous'. */
  aggregateId: string
  actorId?: string | null
  metadata?: AnalyticsMetadata
}

function sanitizeMetadata(metadata?: AnalyticsMetadata): AnalyticsMetadata {
  const out: AnalyticsMetadata = {}
  if (!metadata) return out
  for (const [key, value] of Object.entries(metadata)) {
    if (!ALLOWED_METADATA_KEYS.has(key)) continue
    if (typeof value === 'string') out[key] = value.slice(0, 64)
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value
    else if (typeof value === 'boolean') out[key] = value
  }
  return out
}

/** Bucket a result count so search events carry no precise behaviour trace. */
export function resultCountBucket(count: number): string {
  if (count <= 0) return '0'
  if (count <= 5) return '1-5'
  if (count <= 20) return '6-20'
  return '21+'
}

/** Bucket an amount (paise) for analytics; exact amounts stay in Payment rows. */
export function amountBucketPaise(amountPaise: bigint | number): string {
  const rupees = Number(amountPaise) / 100
  if (rupees < 200) return '<200'
  if (rupees < 500) return '200-499'
  if (rupees < 1000) return '500-999'
  return '1000+'
}

/**
 * Record a domain event. Never throws; safe to `void` or await.
 * Returns true if the row was written.
 */
export async function emitEvent(input: EmitEventInput): Promise<boolean> {
  try {
    await db.domainEvent.create({
      data: {
        eventType: input.event,
        aggregateType: input.aggregateType,
        aggregateId: String(input.aggregateId).slice(0, 128),
        actorId: input.actorId ?? null,
        payload: JSON.stringify(sanitizeMetadata(input.metadata)),
      },
    })
    return true
  } catch (err) {
    log.warn({ msg: 'analytics.emit_failed', event: input.event, err: err instanceof Error ? err.message : 'unknown' })
    return false
  }
}
