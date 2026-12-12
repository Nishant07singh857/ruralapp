import { describe, it, expect } from 'vitest'
import { chainedAuditData, withAuditLock, GENESIS_HASH } from '@/lib/audit'
import { verifyChain } from '@/lib/audit-chain'

describe('chainedAuditData', () => {
  it('produces a verifiable chain', () => {
    const a = chainedAuditData({ action: 'A', actorId: 'u1' }, GENESIS_HASH, new Date('2026-12-12T00:00:00Z'))
    const b = chainedAuditData({ action: 'B' }, a.hash, new Date('2026-12-12T00:01:00Z'))
    const rows = [
      { id: '1', ...a, createdAt: a.createdAt.toISOString() },
      { id: '2', ...b, createdAt: b.createdAt.toISOString() },
    ]
    expect(verifyChain(rows as any).ok).toBe(true)
  })
  it('withAuditLock serializes', async () => {
    const order: number[] = []
    await Promise.all([1, 2, 3].map((n) => withAuditLock(async () => { order.push(n) })))
    expect(order).toEqual([1, 2, 3])
  })
})
