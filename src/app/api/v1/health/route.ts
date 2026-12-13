import { NextRequest } from 'next/server'
import { ok } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { db } from '@/lib/db'
import { isRazorpayConfigured } from '@/lib/payments/razorpay'
import { storageBackend } from '@/lib/storage'
import { isSentryEnabled } from '@/lib/sentry'
import { rateLimitBackend } from '@/lib/rate-limit'
import crypto from 'crypto'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const startedAt = Date.now()
const DB_TIMEOUT_MS = 2000

async function dbCheck(): Promise<{ status: 'connected' | 'error' | 'timeout'; latencyMs: number }> {
  const start = Date.now()
  try {
    await Promise.race([
      db.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error('db-timeout')), DB_TIMEOUT_MS)),
    ])
    return { status: 'connected', latencyMs: Date.now() - start }
  } catch (err) {
    return {
      status: err instanceof Error && err.message === 'db-timeout' ? 'timeout' : 'error',
      latencyMs: Date.now() - start,
    }
  }
}

// GET /api/v1/health — unauthenticated probe for uptime checks / SLOs
// (docs/SLO.md, docs/UPTIME.md). Depth without leaking: dependency
// entries are configured/not-configured booleans only — never hosts,
// URLs, keys, or error messages that could carry a connection string.
async function healthHandler(_req: NextRequest) {
  const dbResult = await dbCheck()
  const healthy = dbResult.status === 'connected'
  // Public probe: status only. Version/commit/config detail is internal
  // information — available only with the cron secret header.
  const provided = _req.headers.get('x-cron-secret')
  const detailed =
    Boolean(process.env.CRON_SECRET) &&
    Boolean(provided) &&
    // Hash both sides so timingSafeEqual compares equal-length buffers.
    crypto.timingSafeEqual(
      crypto.createHash('sha256').update(provided as string).digest(),
      crypto.createHash('sha256').update(process.env.CRON_SECRET as string).digest(),
    )
  if (!detailed) {
    return ok({ status: healthy ? 'ok' : 'degraded' }, healthy ? 200 : 503)
  }
  return ok(
    {
      status: healthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      version: process.env.APP_VERSION || process.env.npm_package_version || 'unknown',
      commit: process.env.GIT_COMMIT_SHA?.slice(0, 12) || null,
      environment: process.env.NODE_ENV || 'development',
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      db: dbResult.status,
      checks: {
        database: { status: dbResult.status, latencyMs: dbResult.latencyMs },
        payments: { configured: isRazorpayConfigured() },
        storage: { backend: storageBackend() },
        errorReporting: { configured: isSentryEnabled() },
        realtimeRelay: { configured: Boolean(process.env.REALTIME_RELAY_SECRET) },
        redis: { configured: Boolean(process.env.REDIS_URL) },
        rateLimit: { backend: rateLimitBackend() },
      },
    },
    healthy ? 200 : 503,
  )
}

export const GET = withObservability({ name: 'health', readSession: false }, healthHandler)
