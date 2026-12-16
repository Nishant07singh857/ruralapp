import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { syncProcessingPayouts } from '@/lib/settlement'
import { getRazorpayXPayout } from '@/lib/payments/razorpayx'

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

export async function GET() {
  return NextResponse.json({ error: 'Method Not Allowed' }, { status: 405, headers: { Allow: 'POST' } })
}

export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[payout-sync] CRON_SECRET is not configured; refusing to run')
    return NextResponse.json({ error: 'Cron not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const result = await syncProcessingPayouts(db, { fetchPayout: getRazorpayXPayout })
    return ok({ success: true, ...result })
  } catch (error) {
    console.error('[payout-sync] worker failed:', error)
    return NextResponse.json({ error: 'Payout sync failed' }, { status: 500 })
  }
}
