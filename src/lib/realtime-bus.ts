// In-process realtime event bus (DB-optimize/realtime phase).
//
// Why: on Render free there is ONE web service and ONE exposed port —
// the separate socket.io mini-service + Caddy proxy cannot run there,
// so socket realtime silently never connected in that deployment.
// SSE served by Next itself needs no extra process/port and works
// through Cloudflare/Render. Single instance (Render free) means an
// in-process bus is sufficient; if the app ever scales to multiple
// instances, fan out via Redis pub/sub (Upstash) behind this same API.
//
// PHI rule: payloads are the same id/status-only payloads relay()
// already sends; never put clinical content on the bus.

export interface BusEvent {
  channel: string
  event: string
  payload: unknown
}

type Listener = (e: BusEvent) => void

const globalForBus = globalThis as unknown as {
  __swasthBus?: Map<string, Set<Listener>>
  __swasthBusConns?: Map<string, number>
}

const channels: Map<string, Set<Listener>> =
  globalForBus.__swasthBus ?? (globalForBus.__swasthBus = new Map())
const connByUser: Map<string, number> =
  globalForBus.__swasthBusConns ?? (globalForBus.__swasthBusConns = new Map())

// Free-tier guards: one 512MB instance must not be held open by
// unbounded streams. 500 total / 5 per user is far above launch load.
export const MAX_SSE_CONNECTIONS = 500
export const MAX_SSE_PER_USER = 5

let totalConnections = 0

export function publishBusEvent(e: BusEvent): number {
  const set = channels.get(e.channel)
  if (!set || set.size === 0) return 0
  let delivered = 0
  for (const fn of [...set]) {
    try {
      fn(e)
      delivered++
    } catch {
      // one dead listener must not break the publisher
    }
  }
  return delivered
}

export function subscribeBus(
  userId: string,
  channelNames: string[],
  listener: Listener,
): (() => void) | null {
  if (totalConnections >= MAX_SSE_CONNECTIONS) return null
  if ((connByUser.get(userId) ?? 0) >= MAX_SSE_PER_USER) return null
  totalConnections++
  connByUser.set(userId, (connByUser.get(userId) ?? 0) + 1)
  for (const name of channelNames) {
    let set = channels.get(name)
    if (!set) channels.set(name, (set = new Set()))
    set.add(listener)
  }
  let closed = false
  return () => {
    if (closed) return
    closed = true
    totalConnections--
    const left = (connByUser.get(userId) ?? 1) - 1
    if (left <= 0) connByUser.delete(userId)
    else connByUser.set(userId, left)
    for (const name of channelNames) {
      const set = channels.get(name)
      if (!set) continue
      set.delete(listener)
      if (set.size === 0) channels.delete(name)
    }
  }
}

export function busStats() {
  return { connections: totalConnections, channels: channels.size }
}
