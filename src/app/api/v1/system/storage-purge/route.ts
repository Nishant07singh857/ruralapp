import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { runStoragePurgeWorker } from '@/lib/storage-purge'
import { deletePrivateObject } from '@/lib/storage'

export const runtime = 'nodejs'

// POST /api/v1/system/storage-purge — cron-only DPDP storage purge tick.
// Requires header `x-cron-secret` matching env CRON_SECRET; fails closed
// when unset (same contract as /system/cleanup).
//
// Suggested schedule: every 15 minutes. Drains DomainEvent outbox rows
// enqueued by erasure (prescription/lab/insurance/proof-photo objects)
// with retry/backoff + audit (src/lib/storage-purge.ts). Response
// `pending` is the remaining queue depth: 0 = fully drained; failures
// and DEAD rows stay counted so ops can see them. Storage not
// configured => deletes throw, rows stay queued (never faked as done).
function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false
  const a = crypto.createHash('sha256').update(provided).digest()
  const b = crypto.createHash('sha256').update(expected).digest()
  return crypto.timingSafeEqual(a, b)
}

export async function GET() {
  return NextResponse.json({ error: 'Method Not Allowed' }, { status: 405, headers: { Allow: 'POST' } })
}

export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[storage-purge] CRON_SECRET is not configured; refusing to run')
    return NextResponse.json({ error: 'Cron not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const result = await runStoragePurgeWorker(db, { deleteObject: deletePrivateObject })
    return ok({ success: true, ...result })
  } catch (error) {
    console.error('[storage-purge] worker failed:', error)
    return NextResponse.json({ error: 'Storage purge failed' }, { status: 500 })
  }
}
