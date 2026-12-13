// Production migrate with Neon wake-up retry.
// Root cause of Render P1001: Neon free compute scales to zero; first
// connection can fail fast while compute wakes, and a single-shot
// `prisma migrate deploy` in the start command killed the whole service.
// Also: schema had no directUrl, so migrations depended on a manual
// DATABASE_URL override in Render. Now DIRECT_URL is first-class and
// Neon URLs go over WebSocket: preserve channel_binding=require
// (deleting it coincided with password-auth failures on PG18) and do
// NOT add connect_timeout (Prisma-engine param, unknown to the
// pg-based serverless driver). Non-Neon TCP keeps the old sanitizing.
import { spawnSync } from 'node:child_process'

export function sanitizeDbUrl(raw) {
  if (!raw) return raw
  try {
    const url = new URL(raw)
    if (url.hostname.endsWith('.neon.tech')) {
      if (!url.searchParams.has('sslmode')) url.searchParams.set('sslmode', 'require')
      if (!url.searchParams.has('channel_binding')) url.searchParams.set('channel_binding', 'require')
      url.searchParams.delete('connect_timeout')
      url.searchParams.delete('pool_timeout')
      url.searchParams.delete('pgbouncer')
      url.searchParams.delete('connection_limit')
    } else {
      url.searchParams.delete('channel_binding')
      if (!url.searchParams.has('connect_timeout'))
        url.searchParams.set('connect_timeout', '30')
    }
    return url.toString()
  } catch { return raw }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const direct = sanitizeDbUrl(process.env.DIRECT_URL || process.env.DATABASE_URL)
  if (!direct) { console.error('DIRECT_URL/DATABASE_URL missing'); process.exit(1) }
  // Keep original pooled DATABASE_URL for the pooled-host variant.
  const env = { ...process.env, DATABASE_URL: direct, DIRECT_URL: direct, NEON_POOLED_URL: process.env.DATABASE_URL || '' }
  // Render->Neon TCP 5432 unreachable (P1001 instant, compute active):
  // Neon URLs migrate over WebSocket 443 instead of Prisma CLI TCP.
  const isNeon = (() => { try { return new URL(direct).hostname.endsWith('.neon.tech') } catch { return false } })()
  // migrate-neon-ws itself tries 6+ connection variants per run, so
  // fewer outer retries (auth failure is not a wake-up issue).
  for (let attempt = 1; attempt <= 4; attempt++) {
    const r = isNeon
      ? spawnSync('node', ['scripts/migrate-neon-ws.mjs'], { env, stdio: 'inherit' })
      : spawnSync('bun', ['x','prisma', 'migrate', 'deploy'], { env, stdio: 'inherit' })
    if (r.status === 0) process.exit(0)
    console.error(`migrate attempt ${attempt}/4 failed, retrying in 10s (Neon wake-up)`)
    spawnSync('sleep', ['10'])
  }
  process.exit(1)
}
