import { PrismaClient } from '@prisma/client'
import { chainedAuditData, withAuditLock, GENESIS_HASH } from './audit'

// @ts-ignore
BigInt.prototype.toJSON = function () {
  return Number(this.toString());
};

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

const basePrisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['query'],
  })

// Audit hash-chaining (180d): intercept every auditLog.create so all
// ~138 call sites append chained rows without touching each one.
// Pre-migration (no seq/prevHash/hash columns) falls back to a plain
// insert with a warning; post-migration a chaining failure must not
// silently drop the audit row, so it also falls back but logs loudly.
export const db: PrismaClient = (basePrisma as any).$extends({
  query: {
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
            console.warn('[audit] hash-chain append failed, plain insert:', msg)
            return query(args)
          }
        })
      },
    },
  },
})

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db as unknown as PrismaClient
