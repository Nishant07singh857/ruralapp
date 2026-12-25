import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'

// POST /api/v1/system/cleanup — cron-only housekeeping.
// Requires header `x-cron-secret` matching env CRON_SECRET. Fails closed
// when CRON_SECRET is unset. Audit logs are NEVER deleted here (they are
// the accountability record); only old notifications are pruned.
function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false
  // Hash both sides so timingSafeEqual always compares equal-length buffers.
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
    log.error({ msg: '[cleanup] CRON_SECRET is not configured; refusing to run' })
    return NextResponse.json({ error: 'Cleanup not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response

  try {
    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

    const deletedNotifications = await db.notification.deleteMany({
      where: { createdAt: { lt: thirtyDaysAgo } },
    })

    return ok({
      success: true,
      cleaned: {
        notifications: deletedNotifications.count,
      },
    })
  } catch (error) {
    log.error({ msg: 'system/cleanup error', err: error })
    return NextResponse.json({ error: 'Cleanup failed' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
