import { NextRequest } from 'next/server'
import { ok } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { db } from '@/lib/db'

export const runtime = 'nodejs'

const VERSION = '1.0.0'

// GET /api/v1/health
// Lightweight health probe — does NOT require auth.
// Returns { status, timestamp, db, version }.
async function healthHandler(_req: NextRequest) {
  let dbStatus: 'connected' | 'error' = 'error'
  try {
    // Cheap probe — `$queryRaw` works on SQLite via Prisma.
    await db.$queryRaw`SELECT 1`
    dbStatus = 'connected'
  } catch {
    dbStatus = 'error'
  }
  const status = dbStatus === 'connected' ? 'ok' : 'degraded'
  return ok(
    {
      status,
      timestamp: new Date().toISOString(),
      db: dbStatus,
      version: VERSION,
    },
    status === 'ok' ? 200 : 503,
  )
}

export const GET = withObservability({ name: 'health', readSession: false }, healthHandler)
