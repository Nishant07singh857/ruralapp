import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { runSupportEscalations } from '@/lib/support-sla'

export const runtime = 'nodejs'

// POST /api/v1/system/support-escalations — cron-only SLA breach sweep.
// Requires header `x-cron-secret` matching env CRON_SECRET; fails closed
// when unset (same contract as /system/cleanup).
//
// Suggested schedule: every 15 minutes (URGENT first-response SLA is 1h).
// Raises escalationLevel on breached open tickets (1 = first-response,
// 2 = resolution), stamps slaBreachedAt/escalatedAt, notifies admins.
// Idempotent: tickets already at the required level are skipped.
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
    console.error('[support-escalations] CRON_SECRET is not configured; refusing to run')
    return NextResponse.json({ error: 'Cron not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await runSupportEscalations(db, new Date())
    return ok({ success: true, ...result })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Support escalations failed' }, { status: 500 })
  }
}
