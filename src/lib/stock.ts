// Stock reservation (foundation phase) — no oversell.
//
// Two stock representations exist in the schema:
//   PharmacyStock (batch-level: quantity on hand + reservedQuantity,
//     linked to a medicine via MedicineBatch -> MedicinePackage) and
//   Inventory (one row per pharmacy+medicine: quantity on hand only).
//
// reserveStock() prefers PharmacyStock when rows exist for the medicine:
// batches are allocated FEFO (earliest expiry first, expired batches
// skipped), reservedQuantity is bumped with a conditional UPDATE
// (quantity - reservedQuantity >= needed) so concurrent orders cannot
// oversell, and a StockReservation row with an expiry is created.
// When only an Inventory row exists, its quantity is conditionally
// decremented (that decrement IS the hold) and the hold is recorded in
// AuditLog (STOCK_RESERVED) because StockReservation.pharmacyStockId is a
// required FK that Inventory rows cannot satisfy.
//
// releaseStock() (cancel/reject/expire) returns the hold;
// consumeStock() (dispense/confirm) decrements on-hand for PharmacyStock
// (Inventory was already decremented at reserve time). Both are
// idempotent. Non-catalog items (no medicineId) have no stock row and are
// not tracked — the pharmacy confirms availability manually.

export const RESERVATION_TTL_MS = 48 * 60 * 60 * 1000
export const LOW_STOCK_THRESHOLD = 5

export class InsufficientStock extends Error {
  readonly code = 'INSUFFICIENT_STOCK'
  readonly medicineName: string
  constructor(medicineName: string) {
    super(`Insufficient stock for ${medicineName}`)
    this.name = 'InsufficientStock'
    this.medicineName = medicineName
  }
}

/**
 * Stock quantities are positive integers, everywhere. A negative or
 * fractional quantity is rejected before any write — decrementing by a
 * negative quantity would silently INCREASE inventory.
 */
export function assertPositiveStockQuantity(quantity: unknown, what = 'quantity'): number {
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity <= 0) {
    throw new RangeError(`${what} must be a positive integer, got ${String(quantity)}`)
  }
  return quantity
}

export function isReservationExpired(
  reservation: { status?: string | null; expiresAt?: Date | string | null },
  now: Date = new Date(),
): boolean {
  if (reservation.status && reservation.status !== 'ACTIVE') return false
  if (!reservation.expiresAt) return false
  const at = new Date(reservation.expiresAt).getTime()
  return !Number.isNaN(at) && at <= now.getTime()
}

/** Reserved qty that still counts at `now` (expired holds count as free). */
export function activeReservedQuantity(
  reservations: Array<{ quantity: number; status?: string | null; expiresAt?: Date | string | null }>,
  now: Date = new Date(),
): number {
  let total = 0
  for (const r of reservations || []) {
    if (r.status && r.status !== 'ACTIVE') continue
    if (isReservationExpired(r, now)) continue
    total += assertPositiveStockQuantity(r.quantity, 'reservation quantity')
  }
  return total
}

/** Expiry-aware availability for one batch stock row (read path). */
export function availableFromBatchStock(
  stock: { quantity: number },
  reservations: Array<{ quantity: number; status?: string | null; expiresAt?: Date | string | null }>,
  now: Date = new Date(),
): number {
  if (!Number.isInteger(stock.quantity) || stock.quantity < 0) {
    throw new RangeError(`stock quantity must be a non-negative integer, got ${stock.quantity}`)
  }
  return Math.max(0, stock.quantity - activeReservedQuantity(reservations, now))
}

export interface ReserveItem {
  medicineId?: string | null
  medicineName: string
  quantity: number
}

export interface ReserveResult {
  reservations: Array<{ pharmacyStockId: string; quantity: number; batchNumber?: string }>
  inventoryHolds: Array<{ inventoryId: string; medicineId: string; quantity: number }>
  lowStock: Array<{ medicineName: string; available: number }>
}

async function reserveFromPharmacyStock(
  tx: any,
  pharmacyId: string,
  orderId: string,
  item: ReserveItem,
  expiresAt: Date,
  result: ReserveResult,
): Promise<boolean> {
  const stocks = await tx.pharmacyStock.findMany({
    where: {
      pharmacyId,
      medicineBatch: { medicinePackage: { medicineId: item.medicineId } },
    },
    include: { medicineBatch: true },
  })
  if (!stocks.length) return false

  const now = Date.now()
  // FEFO: earliest expiry first; expired batches are never dispensed.
  const usable = stocks
    .filter((s: any) => s.medicineBatch?.expiryDate && s.medicineBatch.expiryDate.getTime() > now)
    .sort(
      (a: any, b: any) =>
        a.medicineBatch.expiryDate.getTime() - b.medicineBatch.expiryDate.getTime(),
    )

  // Expiry check on read: stale ACTIVE holds on these batches are
  // expired (and their reservedQuantity returned) before availability
  // is judged, so an abandoned order cannot leak stock forever even
  // if the sweep job has not run.
  const stale = await tx.stockReservation.findMany({
    where: {
      pharmacyStockId: { in: usable.map((st: any) => st.id) },
      status: 'ACTIVE',
      expiresAt: { lte: new Date(now) },
    },
  })
  for (const r of stale) {
    assertPositiveStockQuantity(r.quantity, 'reservation quantity')
    const claimed = await tx.stockReservation.updateMany({
      where: { id: r.id, status: 'ACTIVE' },
      data: { status: 'EXPIRED', releasedAt: new Date(now) },
    })
    if (claimed.count !== 1) continue
    await tx.$executeRaw`
      UPDATE "PharmacyStock"
      SET "reservedQuantity" = GREATEST(0, "reservedQuantity" - ${r.quantity})
      WHERE "id" = ${r.pharmacyStockId}`
    const stockRow = usable.find((st: any) => st.id === r.pharmacyStockId)
    if (stockRow) stockRow.reservedQuantity = Math.max(0, stockRow.reservedQuantity - r.quantity)
    await tx.inventoryTransaction.create({
      data: {
        pharmacyId,
        stockId: r.pharmacyStockId,
        type: 'EXPIRED',
        quantity: r.quantity,
        referenceType: 'ORDER',
        referenceId: r.orderId ?? orderId,
      },
    })
  }

  let remaining = item.quantity
  for (const stock of usable) {
    if (!Number.isInteger(stock.quantity) || stock.quantity < 0 ||
        !Number.isInteger(stock.reservedQuantity) || stock.reservedQuantity < 0) {
      throw new RangeError(`Corrupt stock row ${stock.id}: quantity/reservedQuantity must be non-negative integers`)
    }
    if (remaining <= 0) break
    const available = stock.quantity - stock.reservedQuantity
    if (available <= 0) continue
    const take = Math.min(available, remaining)
    // Conditional update: only succeeds if enough unreserved stock remains
    // at write time — this is the no-oversell guard under concurrency.
    const updated = await tx.$executeRaw`
      UPDATE "PharmacyStock"
      SET "reservedQuantity" = "reservedQuantity" + ${take}
      WHERE "id" = ${stock.id} AND "quantity" - "reservedQuantity" >= ${take}`
    if (updated !== 1) throw new InsufficientStock(item.medicineName)
    await tx.stockReservation.create({
      data: {
        pharmacyStockId: stock.id,
        orderId,
        quantity: take,
        status: 'ACTIVE',
        expiresAt,
      },
    })
    await tx.inventoryTransaction.create({
      data: {
        pharmacyId,
        stockId: stock.id,
        type: 'RESERVE',
        quantity: take,
        referenceType: 'ORDER',
        referenceId: orderId,
      },
    })
    result.reservations.push({
      pharmacyStockId: stock.id,
      quantity: take,
      batchNumber: stock.medicineBatch?.batchNumber,
    })
    remaining -= take
  }
  if (remaining > 0) throw new InsufficientStock(item.medicineName)

  const totalAvailable = usable.reduce(
    (sum: number, s: any) => sum + Math.max(0, s.quantity - s.reservedQuantity),
    0,
  ) - item.quantity
  if (totalAvailable <= LOW_STOCK_THRESHOLD) {
    result.lowStock.push({ medicineName: item.medicineName, available: totalAvailable })
  }
  return true
}

async function reserveFromInventory(
  tx: any,
  pharmacyId: string,
  orderId: string,
  item: ReserveItem,
  result: ReserveResult,
): Promise<void> {
  const inv = await tx.inventory.findUnique({
    where: { pharmacyId_medicineId: { pharmacyId, medicineId: item.medicineId } },
  })
  if (!inv) throw new InsufficientStock(item.medicineName)
  if (!Number.isInteger(inv.quantity) || inv.quantity < 0) {
    throw new RangeError(`Corrupt inventory row ${inv.id}: quantity must be a non-negative integer`)
  }
  if (inv.expiryDate && inv.expiryDate.getTime() <= Date.now()) {
    throw new InsufficientStock(item.medicineName)
  }
  // Conditional decrement: fails (count 0) if a concurrent order took the
  // stock first.
  const updated = await tx.inventory.updateMany({
    where: { id: inv.id, quantity: { gte: item.quantity } },
    data: { quantity: { decrement: item.quantity } },
  })
  if (updated.count !== 1) throw new InsufficientStock(item.medicineName)
  const remainingQty = inv.quantity - item.quantity
  await tx.inventory.update({
    where: { id: inv.id },
    data: {
      availabilityStatus:
        remainingQty === 0 ? 'OUT_OF_STOCK' : remainingQty <= LOW_STOCK_THRESHOLD ? 'LIMITED' : 'AVAILABLE',
    },
  })
  result.inventoryHolds.push({
    inventoryId: inv.id,
    medicineId: item.medicineId as string,
    quantity: item.quantity,
  })
  if (remainingQty <= LOW_STOCK_THRESHOLD) {
    result.lowStock.push({ medicineName: item.medicineName, available: remainingQty })
  }
}

/**
 * Reserve stock for an order inside the caller's transaction.
 * Throws InsufficientStock (rolling the transaction back) on any shortfall.
 */
export async function reserveStock(
  tx: any,
  input: {
    pharmacyId: string
    orderId: string
    items: ReserveItem[]
    pharmacyOwnerUserId?: string | null
    actorId?: string
    expiresAt?: Date
  },
): Promise<ReserveResult> {
  const result: ReserveResult = { reservations: [], inventoryHolds: [], lowStock: [] }
  const expiresAt = input.expiresAt ?? new Date(Date.now() + RESERVATION_TTL_MS)
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    throw new RangeError('reservation expiresAt must be in the future')
  }
  // Validate every quantity before any write (negative qty would
  // otherwise increment inventory via a negative decrement).
  for (const item of input.items) assertPositiveStockQuantity(item.quantity)

  for (const item of input.items) {
    if (!item.medicineId) continue // non-catalog: no stock tracking
    const viaBatch = await reserveFromPharmacyStock(
      tx, input.pharmacyId, input.orderId, item, expiresAt, result,
    )
    if (!viaBatch) {
      await reserveFromInventory(tx, input.pharmacyId, input.orderId, item, result)
    }
  }

  if (result.inventoryHolds.length) {
    await tx.auditLog.create({
      data: {
        actorId: input.actorId || null,
        action: 'STOCK_RESERVED',
        resourceType: 'Order',
        resourceId: input.orderId,
        metadata: JSON.stringify({ inventoryHolds: result.inventoryHolds, expiresAt }),
      },
    })
  }

  for (const low of result.lowStock) {
    await tx.auditLog.create({
      data: {
        actorId: input.actorId || null,
        action: 'LOW_STOCK',
        resourceType: 'Pharmacy',
        resourceId: input.pharmacyId,
        metadata: JSON.stringify({ ...low, orderId: input.orderId }),
      },
    })
    if (input.pharmacyOwnerUserId) {
      await tx.notification.create({
        data: {
          userId: input.pharmacyOwnerUserId,
          type: 'LOW_STOCK',
          title: 'Low stock alert',
          message: `${low.medicineName} is down to ${low.available} unit(s) available.`,
          data: JSON.stringify({ pharmacyId: input.pharmacyId, ...low }),
        },
      })
    }
  }
  return result
}

export interface InventoryHoldState {
  holds: Array<{ inventoryId: string; medicineId: string; quantity: number }>
  expiresAt: Date | null
  expired: boolean
}

/** Current inventory holds for an order + whether they have expired. */
export async function inventoryHoldStateForOrder(
  tx: any,
  orderId: string,
  now: Date = new Date(),
): Promise<InventoryHoldState> {
  const logs = await tx.auditLog.findMany({
    where: { resourceType: 'Order', resourceId: orderId, action: { in: ['STOCK_RESERVED', 'STOCK_RELEASED', 'STOCK_CONSUMED'] } },
    orderBy: { createdAt: 'asc' },
  })
  let holds: any[] = []
  let expiresAt: Date | null = null
  for (const log of logs) {
    if (log.action === 'STOCK_RESERVED') {
      try {
        const meta = JSON.parse(log.metadata || '{}')
        holds = meta.inventoryHolds || []
        expiresAt = meta.expiresAt ? new Date(meta.expiresAt) : null
      } catch { holds = []; expiresAt = null }
    } else {
      holds = [] // released or consumed: nothing left to release
      expiresAt = null
    }
  }
  for (const hold of holds) {
    if (!hold?.inventoryId) throw new RangeError('Corrupt inventory hold: inventoryId missing')
    assertPositiveStockQuantity(hold.quantity, 'inventory hold quantity')
  }
  return {
    holds,
    expiresAt,
    expired: holds.length > 0 && !!expiresAt && expiresAt.getTime() <= now.getTime(),
  }
}

async function inventoryHoldsForOrder(tx: any, orderId: string): Promise<any[]> {
  return (await inventoryHoldStateForOrder(tx, orderId)).holds
}

/** Release all holds for an order (cancel / reject / expiry). Idempotent. */
export async function releaseStock(
  tx: any,
  input: { orderId: string; actorId?: string; expired?: boolean; inventoryOnly?: boolean },
): Promise<{ releasedReservations: number; releasedInventoryHolds: number }> {
  const reservations = input.inventoryOnly
    ? []
    : await tx.stockReservation.findMany({
        where: { orderId: input.orderId, status: 'ACTIVE' },
        include: { pharmacyStock: true },
      })
  // Validate before mutating anything (negative qty would inflate stock).
  for (const r of reservations) assertPositiveStockQuantity(r.quantity, 'reservation quantity')
  const holds = await inventoryHoldsForOrder(tx, input.orderId)
  let releasedReservations = 0
  for (const r of reservations) {
    const claimed = await tx.stockReservation.updateMany({
      where: { id: r.id, status: 'ACTIVE' },
      data: { status: input.expired ? 'EXPIRED' : 'RELEASED', releasedAt: new Date() },
    })
    if (claimed.count !== 1) continue
    await tx.$executeRaw`
      UPDATE "PharmacyStock"
      SET "reservedQuantity" = GREATEST(0, "reservedQuantity" - ${r.quantity})
      WHERE "id" = ${r.pharmacyStockId}`
    await tx.inventoryTransaction.create({
      data: {
        pharmacyId: r.pharmacyStock.pharmacyId,
        stockId: r.pharmacyStockId,
        type: input.expired ? 'EXPIRED' : 'RELEASE',
        quantity: r.quantity,
        referenceType: 'ORDER',
        referenceId: input.orderId,
      },
    })
    releasedReservations += 1
  }

  for (const hold of holds) {
    const inv = await tx.inventory.findUnique({ where: { id: hold.inventoryId } })
    if (!inv) continue
    if (!Number.isInteger(inv.quantity) || inv.quantity < 0) {
      throw new RangeError(`Corrupt inventory row ${inv.id}: quantity must be a non-negative integer`)
    }
    const newQty = inv.quantity + hold.quantity
    await tx.inventory.update({
      where: { id: hold.inventoryId },
      data: {
        quantity: newQty,
        availabilityStatus: newQty <= LOW_STOCK_THRESHOLD ? 'LIMITED' : 'AVAILABLE',
      },
    })
  }
  if (holds.length) {
    await tx.auditLog.create({
      data: {
        actorId: input.actorId || null,
        action: 'STOCK_RELEASED',
        resourceType: 'Order',
        resourceId: input.orderId,
        metadata: JSON.stringify({ inventoryHolds: holds, expired: !!input.expired }),
      },
    })
  }
  return { releasedReservations, releasedInventoryHolds: holds.length }
}

/**
 * Consume holds on dispense/confirm: PharmacyStock on-hand and reserved
 * both decrement; Inventory was already decremented at reserve time.
 * Idempotent; a no-op for legacy orders with no reservation.
 */
export async function consumeStock(
  tx: any,
  input: { orderId: string; actorId?: string },
): Promise<{ consumedReservations: number }> {
  const reservations = await tx.stockReservation.findMany({
    where: { orderId: input.orderId, status: 'ACTIVE' },
    include: { pharmacyStock: true },
  })
  for (const r of reservations) assertPositiveStockQuantity(r.quantity, 'reservation quantity')
  let consumed = 0
  for (const r of reservations) {
    const claimed = await tx.stockReservation.updateMany({
      where: { id: r.id, status: 'ACTIVE' },
      data: { status: 'CONSUMED', releasedAt: new Date() },
    })
    if (claimed.count !== 1) continue
    await tx.$executeRaw`
      UPDATE "PharmacyStock"
      SET "quantity" = GREATEST(0, "quantity" - ${r.quantity}),
          "reservedQuantity" = GREATEST(0, "reservedQuantity" - ${r.quantity})
      WHERE "id" = ${r.pharmacyStockId}`
    await tx.inventoryTransaction.create({
      data: {
        pharmacyId: r.pharmacyStock.pharmacyId,
        stockId: r.pharmacyStockId,
        type: 'SALE',
        quantity: r.quantity,
        referenceType: 'ORDER',
        referenceId: input.orderId,
      },
    })
    consumed += 1
  }
  const holds = await inventoryHoldsForOrder(tx, input.orderId)
  if (holds.length) {
    await tx.auditLog.create({
      data: {
        actorId: input.actorId || null,
        action: 'STOCK_CONSUMED',
        resourceType: 'Order',
        resourceId: input.orderId,
        metadata: JSON.stringify({ inventoryHolds: holds }),
      },
    })
  }
  return { consumedReservations: consumed }
}

/**
 * Sweep expired Inventory holds (cron). Inventory holds have no table —
 * they are STOCK_RESERVED AuditLog rows with expiresAt in metadata — so
 * this scans those rows (cursor-paginated, bounded) and releases the
 * expired, still-open ones back into Inventory.quantity. Without this,
 * an abandoned order's inventory decrement leaked forever.
 * Returns the number of inventory holds released.
 */
export async function expireStaleInventoryHolds(db: any, now: Date = new Date()): Promise<number> {
  if (typeof db?.auditLog?.findMany !== 'function') return 0
  let released = 0
  const seenOrders = new Set<string>()
  let cursor: string | undefined
  for (let batch = 0; batch < 25; batch++) {
    const logs = await db.auditLog.findMany({
      where: { action: 'STOCK_RESERVED', resourceType: 'Order' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })
    if (!logs.length) break
    cursor = logs[logs.length - 1].id
    for (const log of logs) {
      const orderId = log.resourceId
      if (!orderId || seenOrders.has(orderId)) continue
      let expiresAt: Date | null = null
      try {
        const meta = JSON.parse(log.metadata || '{}')
        expiresAt = meta.expiresAt ? new Date(meta.expiresAt) : null
      } catch { expiresAt = null }
      if (!expiresAt || Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() > now.getTime()) continue
      seenOrders.add(orderId)
      await db.$transaction(async (tx: any) => {
        // Re-check inside the transaction: a release/consume since the
        // scan (or a fresher hold) must not be double-released.
        const state = await inventoryHoldStateForOrder(tx, orderId, now)
        if (!state.expired) return
        const res = await releaseStock(tx, { orderId, expired: true, inventoryOnly: true })
        released += res.releasedInventoryHolds
      })
    }
    if (logs.length < 200) break
  }
  return released
}

/**
 * Sweep expired ACTIVE reservations + inventory holds (cron). Each order
 * is released in its own transaction so one failure does not block the
 * rest. Returns reservations + inventory holds released.
 */
export async function expireStaleReservations(db: any, now: Date = new Date()): Promise<number> {
  const stale = await db.stockReservation.findMany({
    where: { status: 'ACTIVE', expiresAt: { lte: now } },
    select: { orderId: true },
    distinct: ['orderId'],
    take: 200,
  })
  let released = 0
  for (const row of stale) {
    if (!row.orderId) continue
    await db.$transaction(async (tx: any) => {
      const res = await releaseStock(tx, { orderId: row.orderId, expired: true })
      released += res.releasedReservations + res.releasedInventoryHolds
    })
  }
  released += await expireStaleInventoryHolds(db, now)
  return released
}
