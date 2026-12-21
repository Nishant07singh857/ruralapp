import { NextRequest } from 'next/server'
import { ok } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { db } from '@/lib/db'
import { isRazorpayConfigured } from '@/lib/payments/razorpay'
import { storageBackend } from '@/lib/storage'
import { isSentryEnabled } from '@/lib/sentry'
import { rateLimitBackend } from '@/lib/rate-limit'
import { isEmailConfigured } from '@/lib/email'
import { isMessagingConfigured } from '@/lib/messaging'
import { isPushConfigured } from '@/lib/notifications/push'
import { getDbSize } from '@/lib/db-size'
import crypto from 'crypto'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const startedAt = Date.now()
// Degraded-wajah fix (21 Dec 2026): the old 2s single-shot cap reported
// "degraded" whenever Neon compute was waking from suspend or the
// Render instance was cold — the DB was fine, just slow to first byte
// over the WebSocket tunnel. 5s x 2 attempts: attempt 1 absorbs the
// wake, attempt 2 confirms. A genuinely down DB still degrades (503),
// just after ~10s worst case; uptime monitors should allow >=15s.
// Concurrent probes share one in-flight check so a monitor burst cannot
// pile timed-out queries onto the 5-connection pool.
const DB_TIMEOUT_MS = 5000
const DB_ATTEMPTS = 2

type DbCheckResult = { status: 'connected' | 'error' | 'timeout'; latencyMs: number; attempts: number }
let inFlightDbCheck: Promise<DbCheckResult> | null = null

async function dbCheckOnce(): Promise<DbCheckResult> {
  const start = Date.now()
  let lastStatus: DbCheckResult['status'] = 'error'
  for (let attempt = 1; attempt <= DB_ATTEMPTS; attempt++) {
    try {
      await Promise.race([
        db.$queryRaw`SELECT 1`,
        new Promise((_, reject) => setTimeout(() => reject(new Error('db-timeout')), DB_TIMEOUT_MS)),
      ])
      return { status: 'connected', latencyMs: Date.now() - start, attempts: attempt }
    } catch (err) {
      lastStatus = err instanceof Error && err.message === 'db-timeout' ? 'timeout' : 'error'
    }
  }
  return { status: lastStatus, latencyMs: Date.now() - start, attempts: DB_ATTEMPTS }
}

function dbCheck(): Promise<DbCheckResult> {
  if (!inFlightDbCheck) {
    inFlightDbCheck = dbCheckOnce().finally(() => {
      inFlightDbCheck = null
    })
  }
  return inFlightDbCheck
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
  // Detailed-only extras (audit items 55-57, 60): DB size vs limit,
  // notification channel configuration, retry-queue depth. Counts only,
  // no recipient data; failures report honest null/unknown.
  const [dbSize, outboxCounts] = await Promise.all([
    healthy ? getDbSize() : Promise.resolve(null),
    healthy
      ? db.notificationOutbox
          .groupBy({ by: ['status'], _count: true })
          .then((rows) => Object.fromEntries(rows.map((r) => [r.status, r._count])))
          .catch(() => null)
      : Promise.resolve(null),
  ])
  const email = isEmailConfigured()
  const messaging = isMessagingConfigured()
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
        database: {
          status: dbResult.status,
          latencyMs: dbResult.latencyMs,
          attempts: dbResult.attempts,
          sizeMb: dbSize?.sizeMb ?? null,
          limitMb: dbSize?.limitMb ?? null,
          usedPct: dbSize?.usedPct ?? null,
        },
        payments: { configured: isRazorpayConfigured() },
        storage: { backend: storageBackend() },
        errorReporting: { configured: isSentryEnabled() },
        redis: { configured: Boolean(process.env.REDIS_URL) },
        rateLimit: { backend: rateLimitBackend() },
        notifications: {
          email: email.any,
          sms: messaging.sms,
          whatsapp: messaging.whatsapp,
          push: isPushConfigured(),
          outbox: outboxCounts,
        },
      },
    },
    healthy ? 200 : 503,
  )
}

export const GET = withObservability({ name: 'health', readSession: false }, healthHandler)
