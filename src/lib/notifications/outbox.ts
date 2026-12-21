// Durable notification retry queue (audit item 60).
//
// Flow: a live send fails with a retryable error -> enqueueOutbox()
// stores the NON-SECRET replay payload in NotificationOutbox with
// exponential-backoff nextAttemptAt -> cron route
// POST /api/v1/system/notification-outbox calls processDueOutbox(),
// which replays through the same facades (with enqueue suppressed so a
// replay failure updates the same row instead of duplicating it).
// After maxAttempts the row is DEAD (visible, never silently dropped);
// marketing rows whose user has since opted out become SKIPPED.
//
// SECRET RULE: OTP codes and password-reset links are NEVER queued —
// payload guard below refuses secret-shaped keys, and the OTP/reset
// senders simply do not call enqueue (in-process withRetry only).

import { log } from '@/lib/logger'
import { isRetryableError, nextAttemptAt, RETRY_MAX_ATTEMPTS } from './retry'
import { isMarketingOptedOut, type NotificationCategory } from './preferences'

export type OutboxChannel = 'sms' | 'whatsapp' | 'email' | 'push'
export type OutboxKind =
  | 'sms_template'
  | 'whatsapp_template'
  | 'order_status'
  | 'marketing_whatsapp'
  | 'marketing_email'
  | 'push_user'

export interface EnqueueArgs {
  channel: OutboxChannel
  kind: OutboxKind
  category: NotificationCategory
  userId?: string | null
  recipient: string
  payload: Record<string, unknown>
  dedupeKey?: string
  /** Attempts already made live (usually 1: the failed first send). */
  attemptsSoFar?: number
}

const SECRET_KEY = /(otp|password|passwd|reset.?token|secret|api.?key|auth.?token)/i

/** Payloads carrying secrets must never reach the DB queue. */
export function payloadHasSecret(payload: Record<string, unknown>): boolean {
  return Object.keys(payload).some((k) => SECRET_KEY.test(k))
}

/**
 * Queue a failed send for replay. Best-effort: returns the row id, or
 * null when refused (secret payload / duplicate dedupeKey / DB error) —
 * enqueue failure never masks the original send error.
 */
export async function enqueueOutbox(args: EnqueueArgs): Promise<string | null> {
  if (payloadHasSecret(args.payload)) {
    log.error({ msg: 'outbox enqueue refused: secret-shaped payload key', kind: args.kind })
    return null
  }
  try {
    const { db } = await import('@/lib/db')
    const attempts = Math.max(1, args.attemptsSoFar ?? 1)
    const row = await db.notificationOutbox.create({
      data: {
        channel: args.channel,
        kind: args.kind,
        category: args.category,
        userId: args.userId ?? null,
        recipient: args.recipient,
        payload: JSON.stringify(args.payload),
        status: 'PENDING',
        attempts,
        maxAttempts: RETRY_MAX_ATTEMPTS,
        nextAttemptAt: nextAttemptAt(attempts),
        dedupeKey: args.dedupeKey ?? null,
      },
      select: { id: true },
    })
    return row.id
  } catch (err) {
    log.warn({
      msg: 'outbox enqueue failed',
      kind: args.kind,
      err: err instanceof Error ? err : undefined,
    })
    return null
  }
}

/** Convenience: queue only when the failure is actually retryable. */
export async function enqueueIfRetryable(
  args: EnqueueArgs,
  err: unknown,
): Promise<string | null> {
  if (!isRetryableError(err)) return null
  return enqueueOutbox(args)
}

export interface OutboxRow {
  id: string
  channel: string
  kind: string
  category: string
  userId: string | null
  recipient: string
  payload: string
  attempts: number
  maxAttempts: number
}

type DispatchFn = (row: OutboxRow) => Promise<void>

/**
 * Replay one row through the real senders. Dynamic imports keep this
 * module cycle-free (messaging/email import enqueue from here).
 * Throws on failure; the processor owns backoff/DEAD bookkeeping.
 */
export const dispatchOutboxRow: DispatchFn = async (row) => {
  const payload = JSON.parse(row.payload) as Record<string, any>
  switch (row.kind as OutboxKind) {
    case 'sms_template': {
      const { sendSms } = await import('@/lib/messaging')
      await sendSms(
        { to: row.recipient, body: payload.body || '', templateId: payload.templateId, vars: payload.vars },
        { skipOutbox: true },
      )
      return
    }
    case 'whatsapp_template': {
      const { sendWhatsApp } = await import('@/lib/messaging')
      await sendWhatsApp(
        { to: row.recipient, template: payload.template, vars: payload.vars, lang: payload.lang },
        { skipOutbox: true },
      )
      return
    }
    case 'order_status': {
      const { sendOrderStatusMessage } = await import('@/lib/messaging')
      await sendOrderStatusMessage(
        {
          phone: row.recipient,
          orderId: payload.orderId,
          status: payload.status,
          lang: payload.lang,
          pharmacyName: payload.pharmacyName,
        },
        { skipOutbox: true },
      )
      return
    }
    case 'marketing_whatsapp': {
      // Full re-check (DPDP consent + opt-out) inside sendMarketingMessage.
      const { sendMarketingMessage } = await import('@/lib/messaging')
      await sendMarketingMessage(
        {
          patientId: payload.patientId,
          phone: row.recipient,
          template: payload.template,
          vars: payload.vars,
          lang: payload.lang,
        },
        { skipOutbox: true },
      )
      return
    }
    case 'marketing_email': {
      const { sendMarketingEmail } = await import('@/lib/email')
      await sendMarketingEmail(
        {
          to: row.recipient,
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
          userId: row.userId || undefined,
        },
        { skipOutbox: true },
      )
      return
    }
    case 'push_user': {
      const { sendPushToUser } = await import('./push')
      const result = await sendPushToUser(row.recipient, {
        title: payload.title,
        body: payload.body,
        data: payload.data,
        category: row.category === 'marketing' ? 'marketing' : 'transactional',
      })
      if (result.status === 'sent' || result.status === 'skipped') return
      if (result.status === 'disabled') {
        // Keys missing: not retryable, park as DEAD via non-retryable throw.
        throw Object.assign(new Error('push not configured'), { name: 'EmailNotConfigured' })
      }
      throw new Error(result.error)
    }
    default:
      throw Object.assign(new Error(`unknown outbox kind ${row.kind}`), {
        name: 'EmailNotConfigured',
      })
  }
}

export interface ProcessResult {
  scanned: number
  sent: number
  retried: number
  dead: number
  skipped: number
}

/**
 * Process due PENDING rows (oldest first, bounded batch). Each row is
 * claimed by a conditional update (attempts+1) so overlapping cron runs
 * do not double-send the same row. `dispatch` injectable for tests.
 */
export async function processDueOutbox(
  opts: { limit?: number; now?: Date; dispatch?: DispatchFn } = {},
): Promise<ProcessResult> {
  const { db } = await import('@/lib/db')
  const now = opts.now ?? new Date()
  const dispatch = opts.dispatch ?? dispatchOutboxRow
  const rows = await db.notificationOutbox.findMany({
    where: { status: 'PENDING', nextAttemptAt: { lte: now } },
    orderBy: { nextAttemptAt: 'asc' },
    take: Math.min(Math.max(opts.limit ?? 50, 1), 200),
  })
  const result: ProcessResult = { scanned: rows.length, sent: 0, retried: 0, dead: 0, skipped: 0 }

  for (const row of rows as OutboxRow[]) {
    // Marketing opt-out since enqueue: skip, never send.
    if (row.category === 'marketing' && row.userId && (await isMarketingOptedOut(row.userId))) {
      await db.notificationOutbox.update({
        where: { id: row.id },
        data: { status: 'SKIPPED', lastError: 'marketing_opted_out' },
      })
      result.skipped++
      continue
    }
    // Claim: only the run that flips attempts wins this row.
    const claim = await db.notificationOutbox.updateMany({
      where: { id: row.id, status: 'PENDING', attempts: row.attempts },
      data: { attempts: row.attempts + 1 },
    })
    if (claim.count === 0) continue
    const attempts = row.attempts + 1
    try {
      await dispatch({ ...row, attempts })
      await db.notificationOutbox.update({
        where: { id: row.id },
        data: { status: 'SENT', sentAt: new Date(), lastError: null },
      })
      result.sent++
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error'
      const exhausted = attempts >= row.maxAttempts || !isRetryableError(err)
      await db.notificationOutbox.update({
        where: { id: row.id },
        data: exhausted
          ? { status: 'DEAD', lastError: message.slice(0, 500) }
          : { nextAttemptAt: nextAttemptAt(attempts), lastError: message.slice(0, 500) },
      })
      if (exhausted) result.dead++
      else result.retried++
    }
  }
  return result
}
