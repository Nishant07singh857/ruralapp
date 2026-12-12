'use client'

import * as React from 'react'
// Type-only: socket.io-client itself is dynamic-imported in the effect
// below so it stays out of the initial bundle (perf, Worker E).
import type { Socket } from 'socket.io-client'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'

const RealtimeContext = React.createContext<Socket | null>(null)

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const session = useAppStore((s) => s.session)
  const setChatOpen = useAppStore((s) => s.setChatOpen)
  const [socket, setSocket] = React.useState<Socket | null>(null)

  React.useEffect(() => {
    let cancelled = false
    let s: Socket | null = null
    void (async () => {
    const { io } = await import('socket.io-client')
    if (cancelled) return
    // Prod: Caddy proxies /realtime/* to the realtime service (fixed
    // upstream, no arbitrary-port transform). Socket auth uses the
    // httpOnly swasth-token cookie, verified server-side from claims.
    // socket.io 'path' (not namespace): Caddy strips /realtime and
    // proxies to the realtime service's /socket.io endpoint.
    s = io(process.env.NODE_ENV === 'development' ? 'http://localhost:3003' : undefined, {
      ...(process.env.NODE_ENV === 'development' ? {} : { path: '/realtime/socket.io' }),
      transports: ['websocket'], // Force websocket only â€” HTTP polling hits Next.js and returns HTML
      forceNew: true,
      reconnection: process.env.NODE_ENV !== 'development',
      reconnectionDelay: 1500,
      reconnectionAttempts: 10,
    })

    // No client 'register': server derives rooms from JWT claims only.

    s.on('disconnect', () => {
      // silent
    })

    s.on('connect_error', () => {
      // silent â€” realtime is best-effort
    })

    s.on('notification', (data: any) => {
      if (data?.message) {
        toast(data.title || 'Notification', { description: data.message })
      }
    })

    s.on('order:status', (data: any) => {
      // dispatched to specific subscribers via useRealtimeOrder hook
      window.dispatchEvent(new CustomEvent('swasth:order-status', { detail: data }))
    })

    s.on('delivery:update', (data: any) => {
      window.dispatchEvent(new CustomEvent('swasth:delivery-update', { detail: data }))
    })

    s.on('request:new', (data: any) => {
      window.dispatchEvent(new CustomEvent('swasth:request-new', { detail: data }))
    })

    s.on('request:response', (data: any) => {
      window.dispatchEvent(new CustomEvent('swasth:request-response', { detail: data }))
    })

    s.on('inventory:update', (data: any) => {
      window.dispatchEvent(new CustomEvent('swasth:inventory-update', { detail: data }))
    })

    setSocket(s)
    })()

    return () => {
      cancelled = true
      if (s) {
        s.removeAllListeners()
        s.disconnect()
      }
      setSocket(null)
    }
  }, [session?.userId, session?.role])

  return <RealtimeContext.Provider value={socket}>{children}</RealtimeContext.Provider>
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
    // Fetch a fresh grant on mount and on every reconnect (grants expire).
    // If the grant is unavailable, fail gracefully: no subscribe, no error
    // UI — the page still works via its normal load/refresh.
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
    if (socket.connected) subscribeWithGrant()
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

