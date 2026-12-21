import { NextRequest } from 'next/server'
import { getSession } from '@/lib/api'
import { subscribeBus, type BusEvent } from '@/lib/realtime-bus'
import { verifyChannelGrant } from '@/lib/realtime-grant'
import { z } from 'zod'
import { parseQuery } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const querySchema = z.object({
  channel: z.string().regex(/^(order|request|ticket):[A-Za-z0-9_-]{1,64}$/).optional(),
  grant: z.string().max(512).optional(),
})

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// GET /api/v1/realtime/stream[?channel=order:<id>&grant=<grant>]
// Server-Sent Events realtime that works on a single free-tier web
// service (Render: one process, one port — the socket.io mini-service
// cannot run there). Channels are derived ONLY from verified session
// claims (user/role/pharmacy/doctor/patient), exactly like the socket
// service; order/request/ticket channels additionally require the
// short-lived HMAC grant minted after a DB participation check.
// Payloads are id/status-only (see lib/realtime.ts) — no PHI.
async function GETHandler(req: NextRequest) {
  const session = await getSession(req)
  if (!session) {
    return new Response('Unauthorized', { status: 401 })
  }

  const channelNames = [`user:${session.userId}`, `role:${session.role}`]
  if (session.pharmacyId) channelNames.push(`pharmacy:${session.pharmacyId}`)
  if (session.doctorId) channelNames.push(`doctor:${session.doctorId}`)
  if (session.patientId) channelNames.push(`patient:${session.patientId}`)

  const parsedQuery = parseQuery(req, querySchema)
  if (!parsedQuery.ok) return new Response('Bad channel', { status: 400 })
  const wanted = parsedQuery.data.channel
  const grant = parsedQuery.data.grant || ''
  if (wanted) {
    if (!verifyChannelGrant(grant, session.userId, wanted)) {
      return new Response('Forbidden', { status: 403 })
    }
    channelNames.push(wanted)
  }

  const encoder = new TextEncoder()
  let unsubscribe: (() => void) | null = null
  let heartbeat: ReturnType<typeof setInterval> | null = null

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk))
        } catch {
          cleanup()
        }
      }
      const listener = (e: BusEvent) => {
        send(`event: ${e.event}\ndata: ${JSON.stringify(e.payload ?? {})}\n\n`)
      }
      unsubscribe = subscribeBus(session.userId, channelNames, listener)
      if (!unsubscribe) {
        send(`event: error\ndata: {"code":"TOO_MANY_STREAMS"}\n\n`)
        controller.close()
        return
      }
      send(`retry: 3000\nevent: ready\ndata: {}\n\n`)
      // Heartbeat keeps Render/Cloudflare from idling the stream out
      // and lets the client detect a dead connection.
      heartbeat = setInterval(() => send(`: ping\n\n`), 25_000)
      const cleanup = () => {
        if (heartbeat) clearInterval(heartbeat)
        heartbeat = null
        unsubscribe?.()
        unsubscribe = null
      }
      req.signal.addEventListener('abort', () => {
        cleanup()
        try {
          controller.close()
        } catch {
          /* already closed */
        }
      })
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat)
      unsubscribe?.()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
