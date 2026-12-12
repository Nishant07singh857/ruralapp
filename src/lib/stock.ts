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

  let remaining = item.quantity
  for (const stock of usable) {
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

async function inventoryHoldsForOrder(tx: any, orderId: string): Promise<any[]> {
  const logs = await tx.auditLog.findMany({
    where: { resourceType: 'Order', resourceId: orderId, action: { in: ['STOCK_RESERVED', 'STOCK_RELEASED', 'STOCK_CONSUMED'] } },
    orderBy: { createdAt: 'asc' },
  })
  let holds: any[] = []
  for (const log of logs) {
    if (log.action === 'STOCK_RESERVED') {
      try { holds = JSON.parse(log.metadata || '{}').inventoryHolds || [] } catch { holds = [] }
    } else {
      holds = [] // released or consumed: nothing left to release
    }
  }
  return holds
}

/** Release all holds for an order (cancel / reject / expiry). Idempotent. */
export async function releaseStock(
  tx: any,
  input: { orderId: string; actorId?: string; expired?: boolean },
): Promise<{ releasedReservations: number; releasedInventoryHolds: number }> {
  const reservations = await tx.stockReservation.findMany({
    where: { orderId: input.orderId, status: 'ACTIVE' },
    include: { pharmacyStock: true },
  })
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

  const holds = await inventoryHoldsForOrder(tx, input.orderId)
  for (const hold of holds) {
    const inv = await tx.inventory.findUnique({ where: { id: hold.inventoryId } })
    if (!inv) continue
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
 * Sweep expired ACTIVE reservations (cron). Each order is released in its
 * own transaction so one failure does not block the rest.
 */
export async function expireStaleReservations(db: any, now: Date = new Date()): Promise<number> {
  const stale = await db.stockReservation.findMany({
    where: { status: 'ACTIVE', expiresAt: { lt: now } },
    select: { orderId: true },
    distinct: ['orderId'],
    take: 200,
  })
  let released = 0
  for (const row of stale) {
    if (!row.orderId) continue
    await db.$transaction(async (tx: any) => {
      const res = await releaseStock(tx, { orderId: row.orderId, expired: true })
      released += res.releasedReservations
    })
  }
  return released
}
