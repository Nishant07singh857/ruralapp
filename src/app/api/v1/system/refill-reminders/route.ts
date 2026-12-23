import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { runRefillReminders, syncRefillSchedules } from '@/lib/refill'
import { expireBroadcastTargets } from '@/lib/broadcast'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'

// POST /api/v1/system/refill-reminders — cron-only housekeeping tick.
// Requires header `x-cron-secret` matching env CRON_SECRET; fails closed
// when unset (same contract as /system/cleanup).
//
// Suggested schedule: hourly. Each tick:
//   1. Syncs refill schedules for patients with orders delivered in the
//      last 48h (bounded; full derivation also happens on GET /refills).
//   2. Sends due refill reminders (in-app + WhatsApp rail when configured).
//   3. Expires lapsed broadcast targets / medicine requests (SLA sweep).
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
    log.error({ msg: '[refill-reminders] CRON_SECRET is not configured; refusing to run' })
    return NextResponse.json({ error: 'Cron not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response

  try {
    const now = new Date()
    const since = new Date(now.getTime() - 48 * 3600_000)
    const recentPatients = await db.order.findMany({
      where: { status: 'DELIVERED', updatedAt: { gte: since } },
      select: { patientId: true },
      distinct: ['patientId'],
      take: 200,
    })
    let syncedPatients = 0
    for (const { patientId } of recentPatients) {
      await syncRefillSchedules(db, patientId)
      syncedPatients += 1
    }

    const reminders = await runRefillReminders(db, now)
    const expiry = await expireBroadcastTargets(db, now)

    return ok({ success: true, syncedPatients, reminders, expiry })
  } catch (error) {
    log.error({ msg: 'system/refill-reminders error', err: error })
    return NextResponse.json({ error: 'Refill reminders failed' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
