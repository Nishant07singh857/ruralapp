// Wallet ledger (foundation phase) — real money movement, no phantom credits.
//
// Wallet.balancePaise is a cached projection of WalletTransaction. Every
// movement, in ONE DB transaction:
//   1. ensures the Wallet row exists,
//   2. locks it with SELECT ... FOR UPDATE (serialises concurrent movements
//      for the same user; different users never block each other),
//   3. replays idempotently when idempotencyKey already exists,
//   4. inserts the signed ledger row with balanceAfterPaise,
//   5. updates Wallet.balancePaise to match.
// All amounts are paise (BigInt). Balance can never go negative.

import { db } from '@/lib/db'

export type WalletTxType = 'CREDIT' | 'DEBIT' | 'HOLD' | 'RELEASE' | 'REFUND' | 'ADJUSTMENT'

export class InsufficientWalletBalance extends Error {
  readonly code = 'INSUFFICIENT_WALLET_BALANCE'
  constructor(message = 'Insufficient wallet balance') {
    super(message)
    this.name = 'InsufficientWalletBalance'
  }
}

/**
 * Same idempotencyKey replayed with a DIFFERENT movement (amount, type or
 * wallet). This is an error, never a silent success: a ₹1 CREDIT must not
 * make a later ₹10,000 DEBIT under the same key look done.
 */
export class WalletIdempotencyConflict extends RangeError {
  readonly code = 'IDEMPOTENCY_CONFLICT'
  constructor(message = 'idempotencyKey already used with a different amount/type/wallet') {
    super(message)
    this.name = 'WalletIdempotencyConflict'
  }
}

export class WalletNotActive extends Error {
  readonly code = 'WALLET_NOT_ACTIVE'
  constructor(status: string) {
    super(`Wallet is not ACTIVE (status: ${status})`)
    this.name = 'WalletNotActive'
  }
}

export interface WalletMovementInput {
  userId: string
  /** Positive paise amount; direction is implied by credit/debit. */
  amountPaise: bigint | number
  idempotencyKey: string
  type?: WalletTxType
  referenceType?: string
  referenceId?: string
  description?: string
}

export interface WalletMovementResult {
  transaction: any
  balancePaise: bigint
  idempotentReplay: boolean
}

/**
 * Verify an idempotent replay is the SAME movement: same user/wallet,
 * same signed amount, same type. Any mismatch throws
 * WalletIdempotencyConflict instead of returning the old row as success.
 */
function assertReplayMatches(
  existing: any,
  input: WalletMovementInput,
  signedAmount: bigint,
  defaultType: WalletTxType,
  walletId?: string | null,
): void {
  const type = input.type || defaultType
  if (
    existing.userId !== input.userId ||
    BigInt(existing.amountPaise) !== signedAmount ||
    existing.type !== type ||
    (walletId != null && existing.walletId !== walletId)
  ) {
    throw new WalletIdempotencyConflict(
      `idempotencyKey ${input.idempotencyKey} already used for a different wallet movement ` +
        `(existing user/type/amount do not match this ${type} of ${signedAmount} paise)`,
    )
  }
}

function positivePaise(value: bigint | number): bigint {
  const amount = typeof value === 'bigint' ? value : BigInt(value)
  if (amount <= 0n) throw new RangeError(`amountPaise must be positive, got ${value}`)
  return amount
}

async function move(
  tx: any,
  input: WalletMovementInput,
  signedAmount: bigint,
  defaultType: WalletTxType,
): Promise<WalletMovementResult> {
  if (!input.userId) throw new RangeError('userId is required')
  if (!input.idempotencyKey) throw new RangeError('idempotencyKey is required')

  // Idempotent replay (fast path; re-checked under the row lock below).
  const existing = await tx.walletTransaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  })
  if (existing) {
    // Bind the replay to amount + type + wallet before calling it done.
    const ownerWallet = await tx.wallet.findUnique({
      where: { userId: input.userId },
      select: { id: true },
    }).catch(() => null)
    assertReplayMatches(existing, input, signedAmount, defaultType, ownerWallet?.id ?? null)
    return { transaction: existing, balancePaise: existing.balanceAfterPaise, idempotentReplay: true }
  }

  await tx.wallet.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId },
    update: {},
  })

  // Lock the wallet row for the rest of the transaction.
  const rows = await tx.$queryRaw`
    SELECT "id", "balancePaise", "status" FROM "Wallet"
    WHERE "userId" = ${input.userId} FOR UPDATE`
  const wallet = rows?.[0]
  if (!wallet) throw new Error('Wallet row missing after upsert')
  if (wallet.status !== 'ACTIVE') throw new WalletNotActive(wallet.status)

  // Re-check idempotency under the lock (concurrent same-user retry).
  const raced = await tx.walletTransaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  })
  if (raced) {
    assertReplayMatches(raced, input, signedAmount, defaultType, wallet.id)
    return { transaction: raced, balancePaise: raced.balanceAfterPaise, idempotentReplay: true }
  }

  const balanceBefore = BigInt(wallet.balancePaise)
  const balanceAfter = balanceBefore + signedAmount
  if (balanceAfter < 0n) throw new InsufficientWalletBalance()

  const transaction = await tx.walletTransaction.create({
    data: {
      walletId: wallet.id,
      userId: input.userId,
      type: input.type || defaultType,
      amountPaise: signedAmount,
      balanceAfterPaise: balanceAfter,
      referenceType: input.referenceType || null,
      referenceId: input.referenceId || null,
      idempotencyKey: input.idempotencyKey,
      description: input.description || null,
    },
  })
  await tx.wallet.update({
    where: { id: wallet.id },
    data: { balancePaise: balanceAfter },
  })
  return { transaction, balancePaise: balanceAfter, idempotentReplay: false }
}

/**
 * Credit a wallet. Pass an existing Prisma transaction client as `tx` to
 * compose with a larger transaction; otherwise a new transaction is opened.
 */
export async function creditWallet(
  input: WalletMovementInput,
  tx?: any,
): Promise<WalletMovementResult> {
  const amount = positivePaise(input.amountPaise)
  if (tx) return move(tx, input, amount, 'CREDIT')
  return db.$transaction((t: any) => move(t, input, amount, 'CREDIT'))
}

/** Debit a wallet; throws InsufficientWalletBalance rather than overdrawing. */
export async function debitWallet(
  input: WalletMovementInput,
  tx?: any,
): Promise<WalletMovementResult> {
  const amount = positivePaise(input.amountPaise)
  if (tx) return move(tx, input, -amount, 'DEBIT')
  return db.$transaction((t: any) => move(t, input, -amount, 'DEBIT'))
}

export async function getWalletBalancePaise(userId: string): Promise<bigint> {
  const wallet = await db.wallet.findUnique({
    where: { userId },
    select: { balancePaise: true },
  })
  return wallet?.balancePaise ?? 0n
}
