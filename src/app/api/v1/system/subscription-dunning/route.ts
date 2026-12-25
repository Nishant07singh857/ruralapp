import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { evaluateSubscription } from '@/lib/subscription-lifecycle'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'

// POST /api/v1/system/subscription-dunning — cron-only lifecycle tick.
// Requires header `x-cron-secret` matching env CRON_SECRET; fails closed
// when unset (same contract as /system/refill-reminders).
//
// Suggested schedule: daily (hourly is harmless; transitions are
// idempotent). Each tick evaluates ACTIVE/PAST_DUE subscriptions whose
// period has ended (subscription-lifecycle.evaluateSubscription):
//   ACTIVE + cancelAtPeriodEnd past period end -> CANCELLED
//   ACTIVE + autoRenew off past period end     -> EXPIRED
//   ACTIVE + autoRenew on, unpaid              -> PAST_DUE (grace 7d)
//   PAST_DUE past grace                        -> EXPIRED
//   PAST_DUE in grace, retry day reached       -> dunning notification +
//                                                 dunningAttempts++
// New columns (graceEndsAt/cancelAtPeriodEnd/dunningAttempts/nextRetryAt)
// land with the 90-day schema migration (B-care.md). Until then the select
// below uses only pre-existing columns and grace derives from expiresAt;
// writes of new columns are attempted and, if the column does not exist
// yet, the status transition still applies via a fallback update.
function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false
  const a = crypto.createHash('sha256').update(provided).digest()
  const b = crypto.createHash('sha256').update(expected).digest()
  return crypto.timingSafeEqual(a, b)
}

async function GETHandler() {
  return NextResponse.json({ error: 'Method Not Allowed' }, { status: 405, headers: { Allow: 'POST' } })
}

async function POSTHandler(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    log.error({ msg: '[subscription-dunning] CRON_SECRET is not configured; refusing to run' })
    return NextResponse.json({ error: 'Cron not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response

  try {
    const now = new Date()
    const candidates = await (db.subscription as any).findMany({
      where: {
        status: { in: ['ACTIVE', 'PAST_DUE'] },
        expiresAt: { not: null, lte: now },
      },
      orderBy: { expiresAt: 'asc' },
      take: 500,
    })

    const summary = { scanned: candidates.length, transitioned: 0, retries: 0, expired: 0, cancelled: 0, pastDue: 0 }
    for (const sub of candidates) {
      const decision = evaluateSubscription(sub, now)
      if (decision.action === 'NONE') continue

      if (decision.action === 'DUNNING_RETRY') {
        await db.notification.create({
          data: {
            userId: sub.userId,
            type: 'SUBSCRIPTION_PAYMENT_FAILED',
            title: 'Subscription payment pending / भुगतान बाकी है',
            message: `Your ${sub.plan} renewal payment is pending. Access continues for ${decision.graceDaysLeft} more day(s) — please update your payment method to avoid interruption.`,
            data: JSON.stringify({ subscriptionId: sub.id, plan: sub.plan, graceDaysLeft: decision.graceDaysLeft }),
          },
        }).catch(() => null)
        await (db.subscription as any).update({
          where: { id: sub.id },
          data: { dunningAttempts: { increment: 1 }, lastDunningAt: now },
        }).catch(() => null) // pre-migration: notification still sent, counter lands later
        summary.retries += 1
        continue
      }

      const data: any = { status: decision.nextStatus }
      if (decision.action === 'ENTER_PAST_DUE') data.graceEndsAt = decision.graceEndsAt
      if (decision.nextStatus === 'EXPIRED' || decision.nextStatus === 'CANCELLED') {
        data.autoRenew = false
      }
      try {
        await (db.subscription as any).update({ where: { id: sub.id }, data })
      } catch {
        // Pre-migration fallback: status + autoRenew exist today.
        await db.subscription.update({
          where: { id: sub.id },
          data: { status: decision.nextStatus, autoRenew: data.autoRenew ?? sub.autoRenew },
        })
      }
      summary.transitioned += 1
      if (decision.nextStatus === 'EXPIRED') summary.expired += 1
      if (decision.nextStatus === 'CANCELLED') summary.cancelled += 1
      if (decision.nextStatus === 'PAST_DUE') summary.pastDue += 1

      await db.notification.create({
        data: {
          userId: sub.userId,
          type: `SUBSCRIPTION_${decision.nextStatus}`,
          title:
            decision.nextStatus === 'PAST_DUE'
              ? 'Subscription renewal pending'
              : decision.nextStatus === 'CANCELLED'
                ? 'Subscription ended'
                : 'Subscription expired',
          message:
            decision.nextStatus === 'PAST_DUE'
              ? `Your ${sub.plan} renewal payment was not received. You have ${decision.graceDaysLeft} day(s) of grace access.`
              : `Your ${sub.plan} subscription has ${decision.nextStatus === 'CANCELLED' ? 'ended' : 'expired'}. Renew anytime to restore Pro features.`,
          data: JSON.stringify({ subscriptionId: sub.id, plan: sub.plan, reason: decision.reason }),
        },
      }).catch(() => null)
      await db.auditLog.create({
        data: {
          actorRole: 'SYSTEM',
          action: 'SUBSCRIPTION_LIFECYCLE',
          resourceType: 'Subscription',
          resourceId: sub.id,
          metadata: JSON.stringify({ from: sub.status, to: decision.nextStatus, reason: decision.reason }),
        },
      }).catch(() => null)
    }

    return ok({ success: true, ...summary })
  } catch (error) {
    log.error({ msg: 'system/subscription-dunning error', err: error })
    return NextResponse.json({ error: 'Subscription dunning failed' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
