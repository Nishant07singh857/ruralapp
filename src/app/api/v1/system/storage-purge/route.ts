import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { runStoragePurgeWorker } from '@/lib/storage-purge'
import { deletePrivateObject } from '@/lib/storage'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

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

async function GETHandler() {
  return NextResponse.json({ error: 'Method Not Allowed' }, { status: 405, headers: { Allow: 'POST' } })
}

async function POSTHandler(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    log.error({ msg: '[storage-purge] CRON_SECRET is not configured; refusing to run' })
    return NextResponse.json({ error: 'Cron not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  try {
    const result = await runStoragePurgeWorker(db, { deleteObject: deletePrivateObject })
    return ok({ success: true, ...result })
  } catch (error) {
    log.error({ msg: '[storage-purge] worker failed:', err: error })
    return NextResponse.json({ error: 'Storage purge failed' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
