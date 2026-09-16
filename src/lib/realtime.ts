// Helper to relay events to the socket.io mini-service at port 3003.
// The mini-service exposes POST /relay { channel, event, payload } and broadcasts
// to any socket.io clients subscribed to that channel.

const REALTIME_PORT = 3004

export interface RealtimeEvent {
  channel: string
  event: string
  payload: unknown
}

export async function relay(event: RealtimeEvent): Promise<void> {
  try {
    // Internal call to the realtime service's relay port (3004).
    // This port is NOT exposed via Caddy; only the Next.js backend uses it.
    await fetch(`http://localhost:${REALTIME_PORT}/relay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
