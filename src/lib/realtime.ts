// Helper to relay events to the socket.io mini-service at port 3003.
// The mini-service exposes POST /relay { channel, event, payload } and broadcasts
// to any socket.io clients subscribed to that channel.

import { publishBusEvent } from './realtime-bus'

const REALTIME_PORT = Number(process.env.REALTIME_RELAY_PORT || 3004)
const REALTIME_HOST = process.env.REALTIME_RELAY_HOST || '127.0.0.1'

export interface RealtimeEvent {
  channel: string
  event: string
  payload: unknown
}

export async function relay(event: RealtimeEvent): Promise<void> {
  // In-process SSE bus first: this is the path that works on a single
  // free-tier web service (Render). Socket relay below stays for
  // deployments that run the mini-service behind Caddy.
  publishBusEvent(event)
  if (!process.env.REALTIME_RELAY_SECRET && process.env.NODE_ENV === 'production') {
    return // SSE-only deployment; no socket service to relay to
  }
  try {
    // Internal call to the realtime service's relay port (3004).
    // This port is NOT exposed via Caddy; only the Next.js backend uses it.
    // Relay requires the shared secret (see mini-services/realtime-service).
    // REALTIME_RELAY_SECRET must be set to the same value in both processes;
    // in production the relay fails closed without it.
    const relaySecret = process.env.REALTIME_RELAY_SECRET
    if (!relaySecret && process.env.NODE_ENV === 'production') {
      console.error('[realtime] REALTIME_RELAY_SECRET is not set — relay will be rejected')
    }
    await fetch(`http://${REALTIME_HOST}:${REALTIME_PORT}/relay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(relaySecret ? { 'x-relay-secret': relaySecret } : {}),
      },
      body: JSON.stringify(event),
    })
  } catch (e) {
    console.error('[realtime] relay failed:', e)
  }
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
