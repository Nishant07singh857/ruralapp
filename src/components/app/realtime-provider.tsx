'use client'

import * as React from 'react'
import { io, Socket } from 'socket.io-client'
import { useAppStore } from '@/store/app-store'
import { toast } from 'sonner'

const RealtimeContext = React.createContext<Socket | null>(null)

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const session = useAppStore((s) => s.session)
  const setChatOpen = useAppStore((s) => s.setChatOpen)
  const [socket, setSocket] = React.useState<Socket | null>(null)

  React.useEffect(() => {
    // Connect via gateway with XTransformPort=3003 (per project rules)
    const url = process.env.NODE_ENV === 'development' ? 'http://localhost:3003' : '/?XTransformPort=3003'
    const s = io(url, {
      transports: ['websocket'], // Force websocket only â€” HTTP polling hits Next.js and returns HTML
      forceNew: true,
      reconnection: process.env.NODE_ENV !== 'development',
      reconnectionDelay: 1500,
      reconnectionAttempts: 10,
    })

    s.on('connect', () => {
      if (session) {
        s.emit('register', { userId: session.userId, role: session.role })
      }
    })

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

    return () => {
      s.removeAllListeners()
      s.disconnect()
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
    socket.emit('subscribe', channel)
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as any
      if (detail?.orderId === orderId) onUpdate(detail.status)
    }
    window.addEventListener('swasth:order-status', handler as EventListener)
    return () => {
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

