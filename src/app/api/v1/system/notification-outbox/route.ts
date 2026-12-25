import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { ok } from '@/lib/api'
import { processDueOutbox } from '@/lib/notifications/outbox'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// POST /api/v1/system/notification-outbox — cron-only retry processor
// (audit item 60). Call every 1-5 min with header x-cron-secret =
// CRON_SECRET (same contract as /system/cleanup). Fails closed when
// CRON_SECRET is unset. Replays due SMS/WhatsApp/email/push rows with
// backoff; marketing rows re-check consent + opt-out before sending.
function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false
  const a = crypto.createHash('sha256').update(provided).digest()
  const b = crypto.createHash('sha256').update(expected).digest()
  return crypto.timingSafeEqual(a, b)
}

async function GETHandler() {
  return NextResponse.json(
    { error: 'Method Not Allowed' },
    { status: 405, headers: { Allow: 'POST' } },
  )
}

async function POSTHandler(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    log.error({ msg: '[notification-outbox] CRON_SECRET is not configured; refusing to run' })
    return NextResponse.json({ error: 'Outbox processor not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  try {
    const result = await processDueOutbox({ limit: 50 })
    return ok({ success: true, ...result })
  } catch (error) {
    log.error({ msg: '[notification-outbox] processing failed:', err: error })
    return NextResponse.json({ error: 'Outbox processing failed' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
