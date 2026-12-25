import { PrismaClient } from '@prisma/client'
import { neonConfig } from '@neondatabase/serverless'
import { PrismaNeon } from '@prisma/adapter-neon'
import ws from 'ws'
import { chainedAuditData, withAuditLock, GENESIS_HASH } from './audit'
import {
  extractInventoryId,
  extractPharmacyIds,
  invalidatePharmacyDashboard,
} from './pharmacy-cache'
import { log } from '@/lib/logger'

// @ts-ignore
BigInt.prototype.toJSON = function () {
  return Number(this.toString());
};

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

// Neon/Render free-tier pooling: one 512MB instance must not open
// Prisma's default pool (num_cpus*2+1) against Neon's pooled endpoint.
// Cap at 5 connections unless DATABASE_URL already sets a limit;
// pgbouncer=true is required for transaction pooling (prepared
// statements off) when the host is Neon's -pooler endpoint.
export function pooledDatabaseUrl(raw: string | undefined): string | undefined {
  if (!raw) return raw
  try {
    const url = new URL(raw)
    if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', '5')
    if (!url.searchParams.has('pool_timeout')) url.searchParams.set('pool_timeout', '20')
    if (!url.searchParams.has('connect_timeout')) url.searchParams.set('connect_timeout', '30')
    // Neon console strings may carry channel_binding=require (libpq);
    // Prisma's engine + PgBouncer pooler can fail auth with it (P1001).
    url.searchParams.delete('channel_binding')
    if (url.hostname.endsWith('.neon.tech') && !url.searchParams.has('sslmode')) {
      url.searchParams.set('sslmode', 'require')
    }
    if (url.hostname.includes('-pooler') && !url.searchParams.has('pgbouncer')) {
      url.searchParams.set('pgbouncer', 'true')
    }
    return url.toString()
  } catch {
    return raw
  }
}

// Render Singapore -> Neon Singapore direct TCP 5432 is unreachable
// (P1001 in 1-2s, 12 retries, compute active, both branches). Neon
// serverless driver tunnels Postgres over WebSocket on 443, bypassing
// blocked TCP while keeping interactive transactions (22 call sites;
// the HTTP adapter cannot do those). Non-Neon URLs keep native TCP.
export function isNeonUrl(raw: string | undefined): boolean {
  if (!raw) return false
  try { return new URL(raw).hostname.endsWith('.neon.tech') } catch { return false }
}

// WebSocket path URL. Driver 1.2.2 SCRAM is hardcoded
// no-channel-binding and pg ignores channel_binding, so it is kept
// only as a no-op. The load-bearing addition is
// options=endpoint=<id>: Neon proxy routing normally uses TLS SNI,
// which the WS tunnel does not carry; without endpoint routing the
// proxy can land on the wrong endpoint and reject a correct password.
// Prisma-only params must not reach the pg-based driver.
export function neonWsUrl(raw: string): string {
  const url = new URL(raw.trim().replace(/^(['"])(.*)\1$/, '$2'))
  url.searchParams.delete('pgbouncer')
  url.searchParams.delete('connection_limit')
  url.searchParams.delete('pool_timeout')
  url.searchParams.delete('connect_timeout')
  if (!url.searchParams.has('sslmode')) url.searchParams.set('sslmode', 'require')
  if (!url.searchParams.has('channel_binding')) url.searchParams.set('channel_binding', 'require')
  // Pooled (PgBouncer) rejects unsupported startup params incl. options
  // (Neon connection-errors docs); endpoint option is direct-host only.
  if (url.hostname.includes('-pooler')) url.searchParams.delete('options')
  else if (!url.searchParams.has('options')) {
    const endpoint = url.hostname.split('.')[0].replace(/-pooler$/, '')
    url.searchParams.set('options', `endpoint=${endpoint}`)
  }
  return url.toString()
}

function neonAdapter(raw: string) {
  neonConfig.webSocketConstructor = ws
  // Default pipelineConnect='password' pipelines a cleartext password
  // before auth negotiation; it only works for cleartext auth. Neon
  // PG18 uses SCRAM, so disable pipelining to force proper SASL
  // SCRAM-SHA-256 negotiation instead of instant auth failure.
  neonConfig.pipelineConnect = false
  return new PrismaNeon({ connectionString: neonWsUrl(raw), max: 5 })
}

const basePrisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(process.env.DATABASE_URL && isNeonUrl(process.env.DATABASE_URL)
      ? { adapter: neonAdapter(process.env.DATABASE_URL) }
      : process.env.DATABASE_URL
        ? { datasources: { db: { url: pooledDatabaseUrl(process.env.DATABASE_URL) } } }
        : {}),
    // Query logging carries PHI-bearing parameters: development only,
    // never production (final-audit P1). Opt in explicitly with
    // PRISMA_QUERY_LOG=true for a local debug session.
    log:
      process.env.NODE_ENV === 'development' || process.env.PRISMA_QUERY_LOG === 'true'
        ? ['query', 'warn', 'error']
        : ['warn', 'error'],
  })

// Audit hash-chaining (180d): intercept every auditLog.create so all
// ~138 call sites append chained rows without touching each one.
// Pre-migration (no seq/prevHash/hash columns) falls back to a plain
// insert with a warning; post-migration a chaining failure must not
// silently drop the audit row, so it also falls back but logs loudly.
// Pharmacy-dashboard cache invalidation (audit item 47): intercept
// every inventory/pharmacy mutation so stock changes (inventory
// routes, CSV import, order decrement in lib/stock.ts, hold release)
// immediately drop the cached public dashboard instead of serving
// up-to-1h-old stock. pharmacyId comes from args/result; when a
// mutation carries only an inventory id (updateMany decrement), it is
// looked up BEFORE the write (pharmacyId never changes, and after a
// delete the row is gone). Lookup/invalidation failures are swallowed:
// cache freshness must never fail a stock write. The 300s TTL cap in
// redis.ts bounds any miss.
function inventoryMutationHook() {
  return async ({ args, query }: any) => {
    // Resolve the pharmacy BEFORE delete/updateMany removes the trail.
    const preIds = extractPharmacyIds(args, null)
    const inventoryId = preIds.length === 0 ? extractInventoryId(args) : null
    let lookedUp: string | null = null
    if (inventoryId) {
      try {
        const row = await (basePrisma as any).inventory.findUnique({
          where: { id: inventoryId },
          select: { pharmacyId: true },
        })
        lookedUp = row?.pharmacyId ?? null
      } catch {
        // fail-open
      }
    }
    const result = await query(args)
    const ids = new Set([...preIds, ...extractPharmacyIds(args, result)])
    if (lookedUp) ids.add(lookedUp)
    try {
      await Promise.all([...ids].map((id) => invalidatePharmacyDashboard(id)))
    } catch {
      // fail-open
    }
    return result
  }
}

const inventoryHooks = {
  create: inventoryMutationHook(),
  createMany: inventoryMutationHook(),
  update: inventoryMutationHook(),
  updateMany: inventoryMutationHook(),
  upsert: inventoryMutationHook(),
  delete: inventoryMutationHook(),
  deleteMany: inventoryMutationHook(),
}

function pharmacyMutationHook() {
  return async ({ args, query }: any) => {
    const result = await query(args)
    const id =
      (result && typeof result.id === 'string' && result.id) ||
      (args?.where && typeof args.where.id === 'string' && args.where.id) ||
      null
    if (id) {
      try {
        await invalidatePharmacyDashboard(id)
      } catch {
        // fail-open
      }
    }
    return result
  }
}

export const db: PrismaClient = (basePrisma as any).$extends({
  query: {
    inventory: inventoryHooks,
    pharmacy: {
      update: pharmacyMutationHook(),
      updateMany: pharmacyMutationHook(),
      upsert: pharmacyMutationHook(),
      delete: pharmacyMutationHook(),
      deleteMany: pharmacyMutationHook(),
    },
    auditLog: {
      async create({ args, query }: any) {
        return withAuditLock(async () => {
          try {
            const latest = await (basePrisma as any).auditLog.findFirst({
              orderBy: { seq: 'desc' },
              select: { hash: true },
            })
            const data = chainedAuditData(args.data, latest?.hash || GENESIS_HASH)
            return query({ ...args, data })
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            log.warn({ msg: '[audit] hash-chain append failed, plain insert:', err: msg })
            return query(args)
          }
        })
      },
    },
  },
})

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db as unknown as PrismaClient
