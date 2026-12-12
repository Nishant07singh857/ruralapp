import { PrismaClient } from '@prisma/client'

// @ts-ignore
BigInt.prototype.toJSON = function () {
  return Number(this.toString());
};

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['query'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
