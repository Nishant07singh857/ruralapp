// Subscription lifecycle state machine (90-day business phase, partition B).
//
// Pure transitions + Razorpay webhook-event mapping; routes/cron apply the
// results to DB rows. Status vocabulary (String column, CHECK in migration):
//   ACTIVE    paid period running (expiresAt = current period end)
//   PAST_DUE  renewal payment failed / awaiting first payment; access only
//             inside the grace window (see plans.ts subscriptionEntitles)
//   CANCELLED cancel-at-period-end reached its end, or provider cancelled
//   EXPIRED   period/grace ended without payment, or provider completed
//   PAUSED    provider paused (no access, no dunning)
//
// Dunning: renewal failure -> PAST_DUE with graceEndsAt = periodEnd +
// GRACE_DAYS (7). Retry reminders at +1/+3/+5 days into grace; at grace
// end -> EXPIRED. A successful charge at any point -> ACTIVE with the new
// period end and dunning counters reset. Cancel-at-period-end keeps
// ACTIVE + autoRenew=false until expiresAt, then -> CANCELLED (never
// EXPIRED, so churn reporting can tell the two apart).

import { GRACE_DAYS } from '@/lib/plans'

export { GRACE_DAYS }
export const DUNNING_RETRY_DAYS = [1, 3, 5] as const

const DAY_MS = 86400_000
const toMs = (v: Date | string | null | undefined): number | null => {
  if (v == null) return null
  const t = new Date(v).getTime()
  return Number.isFinite(t) ? t : null
}

export interface LifecycleSubscription {
  status: string
  expiresAt?: Date | string | null
  graceEndsAt?: Date | string | null
  autoRenew?: boolean | null
  cancelAtPeriodEnd?: boolean | null
  dunningAttempts?: number | null
  providerSubscriptionId?: string | null
}

export type LifecycleAction =
  | 'NONE'
  | 'ENTER_PAST_DUE' // ACTIVE period ended, auto-renew expected but unpaid
  | 'EXPIRE' // grace or non-renewing period ended
  | 'END_CANCELLED' // cancel-at-period-end reached period end
  | 'DUNNING_RETRY' // still in grace, a retry reminder is due

export interface LifecycleDecision {
  action: LifecycleAction
  /** Status to persist when action != NONE/DUNNING_RETRY. */
  nextStatus: string
  graceEndsAt: Date | null
  /** Whole days left in grace (PAST_DUE only), else null. */
  graceDaysLeft: number | null
  reason: string
}

export function graceEndFor(sub: LifecycleSubscription): Date | null {
  const explicit = toMs(sub.graceEndsAt)
  if (explicit != null) return new Date(explicit)
  const expiresMs = toMs(sub.expiresAt)
  return expiresMs == null ? null : new Date(expiresMs + GRACE_DAYS * DAY_MS)
}

/** Decide what the dunning cron should do with one subscription now. Pure. */
export function evaluateSubscription(
  sub: LifecycleSubscription,
  now: Date = new Date(),
): LifecycleDecision {
  const nowMs = now.getTime()
  const expiresMs = toMs(sub.expiresAt)
  const none = (reason: string): LifecycleDecision => ({
    action: 'NONE', nextStatus: sub.status, graceEndsAt: graceEndFor(sub),
    graceDaysLeft: null, reason,
  })

  switch (sub.status) {
    case 'ACTIVE': {
      if (expiresMs == null || expiresMs > nowMs) return none('period running')
      if (sub.cancelAtPeriodEnd || sub.autoRenew === false) {
        // Distinguish user-cancelled from simply not renewing.
        return sub.cancelAtPeriodEnd
          ? { action: 'END_CANCELLED', nextStatus: 'CANCELLED', graceEndsAt: null, graceDaysLeft: null, reason: 'cancel-at-period-end reached' }
          : { action: 'EXPIRE', nextStatus: 'EXPIRED', graceEndsAt: null, graceDaysLeft: null, reason: 'period ended, auto-renew off' }
      }
      // Auto-renew was expected but no charge landed by period end
      // (webhook normally renews first) -> dunning grace, not instant cut.
      const graceEndsAt = new Date(expiresMs + GRACE_DAYS * DAY_MS)
      if (nowMs > graceEndsAt.getTime()) {
        return { action: 'EXPIRE', nextStatus: 'EXPIRED', graceEndsAt, graceDaysLeft: 0, reason: 'renewal unpaid past grace' }
      }
      return { action: 'ENTER_PAST_DUE', nextStatus: 'PAST_DUE', graceEndsAt, graceDaysLeft: Math.ceil((graceEndsAt.getTime() - nowMs) / DAY_MS), reason: 'renewal payment not received' }
    }
    case 'PAST_DUE': {
      // Awaiting FIRST payment (no period ever ran): no grace, no access;
      // the cron leaves it for checkout/webhook to resolve, expiring only
      // stale rows is a product call — never auto-expire here.
      if (expiresMs == null) return none('awaiting first payment')
      const graceEndsAt = graceEndFor(sub)!
      if (nowMs > graceEndsAt.getTime()) {
        return { action: 'EXPIRE', nextStatus: 'EXPIRED', graceEndsAt, graceDaysLeft: 0, reason: 'grace ended unpaid' }
      }
      const daysIntoGrace = Math.floor((nowMs - expiresMs) / DAY_MS)
      const attempts = sub.dunningAttempts ?? 0
      const retryDue = DUNNING_RETRY_DAYS.some(
        (d, i) => daysIntoGrace >= d && attempts <= i,
      )
      return {
        action: retryDue ? 'DUNNING_RETRY' : 'NONE',
        nextStatus: 'PAST_DUE',
        graceEndsAt,
        graceDaysLeft: Math.ceil((graceEndsAt.getTime() - nowMs) / DAY_MS),
        reason: retryDue ? 'dunning retry reminder due' : 'in grace',
      }
    }
    case 'CANCELLED': {
      // Legacy rows cancelled mid-period keep access until expiresAt
      // (plans.ts); nothing for the cron to flip.
      return none('cancelled')
    }
    default:
      return none(`terminal/unknown status ${sub.status}`)
  }
}

// ---------- Razorpay subscription webhook mapping (pure) ----------

export type WebhookAction =
  | 'ACTIVATE' // authenticated/activated/charged -> ACTIVE, new period
  | 'PAST_DUE' // pending/halted -> dunning grace
  | 'CANCELLED' // provider cancelled (immediate or cycle-end reached)
  | 'EXPIRED' // completed (all cycles done)
  | 'PAUSED'
  | 'IGNORE'

export interface MappedSubscriptionEvent {
  action: WebhookAction
  providerSubscriptionId: string | null
  /** Razorpay current_end (epoch seconds) -> Date, when present. */
  currentPeriodEnd: Date | null
  currentPeriodStart: Date | null
  /** Notes we set at creation: local subscriptionId / plan binding. */
  localSubscriptionId: string | null
  plan: string | null
  reason: string
}

const epochToDate = (v: unknown): Date | null => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : null
}

/**
 * Map a Razorpay subscription webhook payload to a local transition.
 * Entity lives at payload.payload.subscription.entity; a charged event
 * also carries payload.payload.payment.entity (amount checked by caller
 * against the DB row before activating — never trust the event alone).
 */
export function mapRazorpaySubscriptionEvent(payload: any): MappedSubscriptionEvent {
  const event: string = typeof payload?.event === 'string' ? payload.event : ''
  const entity = payload?.payload?.subscription?.entity ?? {}
  const base: Omit<MappedSubscriptionEvent, 'action' | 'reason'> = {
    providerSubscriptionId: typeof entity.id === 'string' ? entity.id : null,
    currentPeriodEnd: epochToDate(entity.current_end),
    currentPeriodStart: epochToDate(entity.current_start),
    localSubscriptionId:
      typeof entity.notes?.subscriptionId === 'string' ? entity.notes.subscriptionId : null,
    plan: typeof entity.notes?.plan === 'string' ? entity.notes.plan : null,
  }
  switch (event) {
    case 'subscription.authenticated':
    case 'subscription.activated':
    case 'subscription.charged':
    case 'subscription.resumed':
      return { ...base, action: 'ACTIVATE', reason: event }
    case 'subscription.pending':
    case 'subscription.halted':
      return { ...base, action: 'PAST_DUE', reason: event }
    case 'subscription.cancelled':
      return { ...base, action: 'CANCELLED', reason: event }
    case 'subscription.completed':
      return { ...base, action: 'EXPIRED', reason: event }
    case 'subscription.paused':
      return { ...base, action: 'PAUSED', reason: event }
    default:
      return { ...base, action: 'IGNORE', reason: event || 'unknown event' }
  }
}

/** Period length fallback when the provider omits current_end. */
export function periodEndFallback(from: Date, paymentCycle: string): Date {
  const days = paymentCycle === 'YEARLY' ? 365 : 30
  return new Date(from.getTime() + days * DAY_MS)
}
