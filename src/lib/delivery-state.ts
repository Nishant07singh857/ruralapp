// Delivery status state machine (90-day, partition C). Pure, unit-tested.
//
// Single source of truth for Delivery.status transitions. The partner
// status route (src/app/api/v1/delivery/orders/[id]/status) and the
// patient tracking UI both derive from this table — do not re-declare
// the flow elsewhere.
//
//   ASSIGNED -> ACCEPTED -> AT_PHARMACY -> PICKED_UP -> IN_TRANSIT
//     -> ARRIVED -> DELIVERED (terminal, OTP-gated)
//   FAILED / CANCELLED are terminal side-exits reachable only before
//   pickup (partner cannot abandon a parcel already in hand; an admin
//   reassigns instead). Reassignment resets to ASSIGNED and is guarded
//   separately (canReassign).

export const DELIVERY_STATUSES = [
  'ASSIGNED',
  'ACCEPTED',
  'AT_PHARMACY',
  'PICKED_UP',
  'IN_TRANSIT',
  'ARRIVED',
  'DELIVERED',
  'FAILED',
  'CANCELLED',
] as const

export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number]

export const DELIVERY_FLOW: Record<DeliveryStatus, DeliveryStatus[]> = {
  ASSIGNED: ['ACCEPTED', 'FAILED', 'CANCELLED'],
  ACCEPTED: ['AT_PHARMACY', 'FAILED', 'CANCELLED'],
  AT_PHARMACY: ['PICKED_UP', 'FAILED'],
  PICKED_UP: ['IN_TRANSIT'],
  IN_TRANSIT: ['ARRIVED'],
  ARRIVED: ['DELIVERED'],
  DELIVERED: [],
  FAILED: [],
  CANCELLED: [],
}

/** Happy-path order for the patient tracking stepper. */
export const DELIVERY_STEPS: DeliveryStatus[] = [
  'ASSIGNED',
  'ACCEPTED',
  'AT_PHARMACY',
  'PICKED_UP',
  'IN_TRANSIT',
  'ARRIVED',
  'DELIVERED',
]

export const TERMINAL_DELIVERY_STATUSES: DeliveryStatus[] = ['DELIVERED', 'FAILED', 'CANCELLED']

/** Statuses that count against a partner's active-delivery cap. */
export const ACTIVE_DELIVERY_STATUSES: DeliveryStatus[] = [
  'ASSIGNED',
  'ACCEPTED',
  'AT_PHARMACY',
  'PICKED_UP',
  'IN_TRANSIT',
  'ARRIVED',
]

/** Order.status lockstep for a delivery transition (null = order unchanged). */
export const DELIVERY_TO_ORDER_STATUS: Record<string, string | null> = {
  ACCEPTED: null,
  AT_PHARMACY: null,
  PICKED_UP: 'OUT_FOR_DELIVERY',
  IN_TRANSIT: null,
  ARRIVED: null,
  DELIVERED: 'DELIVERED',
  FAILED: null,
  CANCELLED: null,
}

export function isDeliveryStatus(value: unknown): value is DeliveryStatus {
  return typeof value === 'string' && (DELIVERY_STATUSES as readonly string[]).includes(value)
}

export function canTransition(from: string, to: string): boolean {
  if (!isDeliveryStatus(from) || !isDeliveryStatus(to)) return false
  return DELIVERY_FLOW[from].includes(to)
}

export function nextDeliveryStates(from: string): DeliveryStatus[] {
  return isDeliveryStatus(from) ? [...DELIVERY_FLOW[from]] : []
}

export function isTerminalDelivery(status: string): boolean {
  return (TERMINAL_DELIVERY_STATUSES as string[]).includes(status)
}

export function isActiveDelivery(status: string): boolean {
  return (ACTIVE_DELIVERY_STATUSES as string[]).includes(status)
}

/**
 * Reassignment (handing the parcel to a different partner, resetting to
 * ASSIGNED) is safe only before pickup. After PICKED_UP the parcel is
 * physically with the partner: only an admin may reassign, and only
 * with a recorded reason (lost partner / emergency handover).
 */
export function canReassign(
  status: string,
  actor: { isAdmin: boolean; reason?: string | null },
): { ok: boolean; code?: string; message?: string } {
  if (isTerminalDelivery(status)) {
    return { ok: false, code: 'DELIVERY_TERMINAL', message: `Delivery is already ${status}` }
  }
  if (['ASSIGNED', 'ACCEPTED', 'AT_PHARMACY'].includes(status)) return { ok: true }
  if (!actor.isAdmin) {
    return {
      ok: false,
      code: 'REASSIGN_AFTER_PICKUP',
      message: 'Cannot reassign after pickup; an admin must do this with a reason',
    }
  }
  if (!actor.reason || actor.reason.trim().length < 4) {
    return {
      ok: false,
      code: 'REASSIGN_REASON_REQUIRED',
      message: 'Admin reassignment after pickup requires a reason',
    }
  }
  return { ok: true }
}

/** Index of a status on the happy path (-1 for FAILED/CANCELLED/unknown). */
export function deliveryStepIndex(status: string): number {
  return DELIVERY_STEPS.indexOf(status as DeliveryStatus)
}
