'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'

// Realtime via Server-Sent Events (DB-optimize/realtime phase).
// The old socket.io path needed a separate mini-service behind Caddy,
// which cannot run on a single free-tier web service (Render: one
// process, one port) — realtime silently never connected there.
// SSE is served by Next itself: channels come from verified session
// claims server-side; order/request/ticket channels need the same
// short-lived grant as before. EventSource auto-reconnects.

type Handler = (data: any) => void

export interface RealtimeShim {
  on: (event: string, handler: Handler) => void
  off: (event: string, handler: Handler) => void
  emit: (event: string, arg?: any) => void
  connected: boolean
}

const KNOWN_EVENTS = [
  'notification',
  'order:status',
  'delivery:update',
  'request:new',
  'request:response',
  'inventory:update',
  'ticket:message',
  'consult:message',
]

const RealtimeContext = React.createContext<RealtimeShim | null>(null)

function dispatchWindow(event: string, data: any) {
  const map: Record<string, string> = {
    'order:status': 'swasth:order-status',
    'delivery:update': 'swasth:delivery-update',
    'request:new': 'swasth:request-new',
    'request:response': 'swasth:request-response',
    'inventory:update': 'swasth:inventory-update',
  }
  if (map[event]) {
    window.dispatchEvent(new CustomEvent(map[event], { detail: data }))
  }
}

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const session = useAppStore((s) => s.session)
  const [shim, setShim] = React.useState<RealtimeShim | null>(null)

  React.useEffect(() => {
    if (!session?.userId) {
      setShim(null)
      return
    }
    const handlers = new Map<string, Set<Handler>>()
    const extraStreams = new Map<string, EventSource>()
    let main: EventSource | null = null
    let closed = false

    const fire = (event: string, data: any) => {
      handlers.get(event)?.forEach((h) => {
        try {
          h(data)
        } catch {
          /* listener error must not kill the stream */
        }
      })
      if (event === 'notification' && data?.message) {
        toast(data.title || 'Notification', { description: data.message })
      }
      dispatchWindow(event, data)
    }

    const attach = (es: EventSource) => {
      for (const ev of KNOWN_EVENTS) {
        es.addEventListener(ev, (e: MessageEvent) => {
          try {
            fire(ev, JSON.parse(e.data))
          } catch {
            /* malformed frame: ignore */
          }
        })
      }
    }

    // Manual reconnect with backoff: native EventSource retries
    // immediately forever and spams the console when the stream is
    // down (401/503). Close on error, retry 5s -> 15s -> 30s cap.
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let retryDelay = 5000
    const connectMain = () => {
      if (closed) return
      main = new EventSource('/api/v1/realtime/stream')
      attach(main)
      main.onopen = () => { retryDelay = 5000; fire('connect', {}) }
      main.onerror = () => {
        main?.close()
        if (closed || retryTimer) return
        retryTimer = setTimeout(() => { retryTimer = null; connectMain() }, retryDelay)
        retryDelay = Math.min(retryDelay * 3, 30000)
      }
    }
    connectMain()
    // SSE heartbeats are outbound; Render free counts inbound traffic
    // for its 15-min sleep timer. A light static ping while the app is
    // open keeps the instance awake for the active user (robots.txt:
    // no DB hit, so Neon compute still sleeps when idle).
    const ping = setInterval(() => {
      if (!document.hidden) void fetch('/robots.txt').catch(() => {})
    }, 10 * 60 * 1000)

    const s: RealtimeShim = {
      connected: true,
      on(event, handler) {
        let set = handlers.get(event)
        if (!set) handlers.set(event, (set = new Set()))
        set.add(handler)
      },
      off(event, handler) {
        handlers.get(event)?.delete(handler)
      },
      emit(event, arg) {
        if (closed) return
        if (event === 'subscribe' && arg?.channel && arg?.grant) {
          if (extraStreams.has(arg.channel)) return
          const url = `/api/v1/realtime/stream?channel=${encodeURIComponent(arg.channel)}&grant=${encodeURIComponent(arg.grant)}`
          const es = new EventSource(url)
          attach(es)
          es.onerror = () => { es.close(); extraStreams.delete(arg.channel) }
          extraStreams.set(arg.channel, es)
        }
        if (event === 'unsubscribe' && typeof arg === 'string') {
          extraStreams.get(arg)?.close()
          extraStreams.delete(arg)
        }
      },
    }
    setShim(s)

    return () => {
      closed = true
      if (retryTimer) clearTimeout(retryTimer)
      clearInterval(ping)
      main?.close()
      extraStreams.forEach((es) => es.close())
      extraStreams.clear()
      setShim(null)
    }
  }, [session?.userId, session?.role])

  return <RealtimeContext.Provider value={shim}>{children}</RealtimeContext.Provider>
}

export function useRealtimeSocket() {
  return React.useContext(RealtimeContext)
}

export function useRealtimeOrder(orderId: string | undefined, onUpdate: (status: string) => void) {
  const socket = useRealtimeSocket()
  React.useEffect(() => {
    if (!socket || !orderId) return
    const channel = `order:${orderId}`
    let cancelled = false

    // Order channels require a per-channel grant (ownership is checked by
    // POST /orders/[id]/channel-grant; knowing the order id is not enough).
    const subscribeWithGrant = async () => {
      try {
        const res = await api.post<{ channel: string; grant: string }>(
          `/orders/${orderId}/channel-grant`,
        )
        if (cancelled || !res?.grant) return
        socket.emit('subscribe', { channel: res.channel || channel, grant: res.grant })
      } catch {
        // Realtime is best-effort; grant unavailable -> stay unsubscribed.
      }
    }
    subscribeWithGrant()
    socket.on('connect', subscribeWithGrant)

    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as any
      if (detail?.orderId === orderId) onUpdate(detail.status)
    }
    window.addEventListener('swasth:order-status', handler as EventListener)
    return () => {
      cancelled = true
      socket.off('connect', subscribeWithGrant)
      socket.emit('unsubscribe', channel)
      window.removeEventListener('swasth:order-status', handler as EventListener)
    }
  }, [socket, orderId, onUpdate])
}

export function useRealtimeRequests(onUpdate: () => void) {
  const socket = useRealtimeSocket()
  React.useEffect(() => {
    if (!socket) return
    const handler = () => onUpdate()
    window.addEventListener('swasth:request-new', handler as EventListener)
    window.addEventListener('swasth:request-response', handler as EventListener)
    return () => {
      window.removeEventListener('swasth:request-new', handler as EventListener)
      window.removeEventListener('swasth:request-response', handler as EventListener)
    }
  }, [socket, onUpdate])
}
