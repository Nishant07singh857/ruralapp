// Central in-app notification + push fan-out (audit items 59/60).
//
// New code should call notifyUser() instead of db.notification.create
// directly: marketing types respect opt-out, transactional types always
// land in the inbox, and a best-effort FCM push goes out alongside
// (honest 'disabled' when FCM keys are absent — inbox is the record).
// Existing direct create() call sites are all transactional care/order
// types, so they remain correct without churn.

import { log } from '@/lib/logger'
import {
  classifyNotificationType,
  isMarketingOptedOut,
  type NotificationCategory,
} from './preferences'

export interface NotifyResult {
  delivered: boolean
  reason?: 'marketing_opted_out'
  notificationId?: string
  pushStatus?: string
}

export async function notifyUser(args: {
  userId: string
  type: string
  title: string
  message: string
  data?: Record<string, unknown>
  category?: NotificationCategory
  /** Set false for inbox-only (e.g. bulk broadcasts). Default true. */
  push?: boolean
}): Promise<NotifyResult> {
  const category = args.category ?? classifyNotificationType(args.type)
  if (category === 'marketing' && (await isMarketingOptedOut(args.userId))) {
    return { delivered: false, reason: 'marketing_opted_out' }
  }
  const { db } = await import('@/lib/db')
  const row = await db.notification.create({
    data: {
      userId: args.userId,
      type: args.type,
      title: args.title,
      message: args.message,
      data: args.data ? JSON.stringify(args.data) : null,
    },
    select: { id: true },
  })
  let pushStatus: string | undefined
  if (args.push !== false) {
    try {
      const { sendPushToUser } = await import('./push')
      const result = await sendPushToUser(args.userId, {
        title: args.title,
        body: args.message,
        type: args.type,
        category,
        data: { notificationId: row.id, type: args.type },
      })
      pushStatus = result.status
      if (result.status === 'failed' && result.retryable) {
        const { enqueueOutbox } = await import('./outbox')
        await enqueueOutbox({
          channel: 'push',
          kind: 'push_user',
          category,
          userId: args.userId,
          recipient: args.userId,
          payload: { title: args.title, body: args.message },
          dedupeKey: `push:${row.id}`,
        })
      }
    } catch (err) {
      // Push is best-effort; the inbox row above is the durable record.
      log.warn({ msg: 'notifyUser push failed', userId: args.userId, err: err instanceof Error ? err : undefined })
      pushStatus = 'failed'
    }
  }
  return { delivered: true, notificationId: row.id, pushStatus }
}
