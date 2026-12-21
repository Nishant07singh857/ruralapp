// Realtime relay: in-process SSE bus only (src/lib/realtime-bus.ts,
// consumed by GET /api/v1/realtime/stream). The old socket.io
// mini-service + Caddy /realtime proxy were removed 2026-12-21
// (AI KAIN audit item 6): Render runs one process/one port, so the
// mini-service could never run in production, and in dev every event
// paid a doomed fetch to localhost:3004 plus an error log. Multi-
// instance fan-out, if ever needed, goes through Redis pub/sub on
// the bus — not a second service.

import { publishBusEvent } from './realtime-bus'

export interface RealtimeEvent {
  channel: string
  event: string
  payload: unknown
}

export async function relay(event: RealtimeEvent): Promise<void> {
  publishBusEvent(event)
}

// Convenience channels
export const channels = {
  user: (userId: string) => `user:${userId}`,
  role: (role: string) => `role:${role}`,
  order: (orderId: string) => `order:${orderId}`,
  request: (requestId: string) => `request:${requestId}`,
  pharmacy: (pharmacyId: string) => `pharmacy:${pharmacyId}`,
}

// Convenience events
export const events = {
  NOTIFICATION: 'notification',
  ORDER_STATUS: 'order:status',
  REQUEST_NEW: 'request:new',
  REQUEST_RESPONSE: 'request:response',
  DELIVERY_UPDATE: 'delivery:update',
}
