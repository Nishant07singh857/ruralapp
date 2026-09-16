import { createServer, IncomingMessage, ServerResponse } from 'http'
import { Server } from 'socket.io'

// ---------- Socket.io server (port 3003, exposed via Caddy to frontend) ----------
const httpServer = createServer()
const io = new Server(httpServer, {
  path: '/',
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 60000,
  pingInterval: 25000,
})

interface ClientMeta {
  userId?: string
  role?: string
  rooms: Set<string>
}
const clients = new Map<string, ClientMeta>()

io.on('connection', (socket) => {
  clients.set(socket.id, { rooms: new Set() })
  console.log(`[realtime] connected: ${socket.id}`)

  socket.on('register', (payload: { userId?: string; role?: string }) => {
    const meta = clients.get(socket.id)
    if (!meta) return
    meta.userId = payload.userId
    meta.role = payload.role
    if (payload.role) {
      socket.join(`role:${payload.role}`)
      meta.rooms.add(`role:${payload.role}`)
    }
    if (payload.userId) {
      socket.join(`user:${payload.userId}`)
      meta.rooms.add(`user:${payload.userId}`)
    }
    console.log(`[realtime] registered user=${payload.userId} role=${payload.role}`)
  })

  socket.on('subscribe', (channel: string) => {
    if (typeof channel !== 'string' || !channel) return
    socket.join(channel)
    clients.get(socket.id)?.rooms.add(channel)
  })

  socket.on('unsubscribe', (channel: string) => {
    socket.leave(channel)
    clients.get(socket.id)?.rooms.delete(channel)
  })

  socket.on('disconnect', () => {
    clients.delete(socket.id)
    console.log(`[realtime] disconnected: ${socket.id}`)
  })

  socket.on('error', (err) => {
    console.error(`[realtime] socket error (${socket.id}):`, err)
  })
})

const SOCKET_PORT = 3003
httpServer.listen(SOCKET_PORT, () => {
  console.log(`[realtime] socket.io listening on :${SOCKET_PORT}`)
})

// ---------- Internal relay HTTP server (port 3004, internal-only) ----------
// Next.js API routes POST here to broadcast events to subscribed socket.io clients.
// This port is NOT exposed via Caddy — it's only for the backend → realtime bridge.
const relayServer = createServer((req: IncomingMessage, res: ServerResponse) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ status: 'ok', connections: clients.size }))
    return
  }
  if (req.method === 'POST' && req.url === '/relay') {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}')
        if (!data.channel || !data.event) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'channel and event required' }))
          return
        }
        io.to(data.channel).emit(data.event, data.payload ?? {})
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, delivered: true }))
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: e?.message ?? 'parse error' }))
      }
    })
    return
  }
  res.writeHead(404)
  res.end('Not Found')
})

const RELAY_PORT = 3004
relayServer.listen(RELAY_PORT, () => {
  console.log(`[realtime] relay listening on :${RELAY_PORT} (internal only)`)
})

process.on('SIGTERM', () => { httpServer.close(); relayServer.close(); process.exit(0) })
process.on('SIGINT', () => { httpServer.close(); relayServer.close(); process.exit(0) })
