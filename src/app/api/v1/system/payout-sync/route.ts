import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { syncProcessingPayouts } from '@/lib/settlement'
import { syncProcessingPartnerPayouts } from '@/lib/partner-settlement'
import { getRazorpayXPayout } from '@/lib/payments/razorpayx'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'

// POST /api/v1/system/payout-sync — cron-only RazorpayX payout
// reconciliation tick. Requires header `x-cron-secret` matching env
// CRON_SECRET; fails closed when unset (same contract as
// /system/storage-purge). Suggested schedule: every 15 minutes.
// Stuck PROCESSING payouts are fetched from the provider and applied:
// processed -> PAID + settlement PAID, terminal failure -> FAILED /
// REVERSED with the ledger debit reversed. Provider not configured =>
// fetches throw, payouts stay PROCESSING (counted as errors, never
// faked as settled).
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
    log.error({ msg: '[payout-sync] CRON_SECRET is not configured; refusing to run' })
    return NextResponse.json({ error: 'Cron not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  try {
    const result = await syncProcessingPayouts(db, { fetchPayout: getRazorpayXPayout })
    const partner = await syncProcessingPartnerPayouts(db as any, {
      fetchPayout: getRazorpayXPayout,
    })
    return ok({ success: true, ...result, partner })
  } catch (error) {
    log.error({ msg: '[payout-sync] worker failed:', err: error })
    return NextResponse.json({ error: 'Payout sync failed' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
