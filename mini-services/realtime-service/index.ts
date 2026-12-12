import { createServer, IncomingMessage, ServerResponse } from 'http'
import { createHmac, timingSafeEqual } from 'crypto'
import { Server } from 'socket.io'

// ---------------------------------------------------------------------------
// Realtime service — security model (P0 fix)
//
// Socket connections REQUIRE a valid app JWT:
//   * HS256, signed with JWT_SECRET (same secret as src/lib/auth.ts),
//     issuer "swasth", not expired.
//   * Token is taken from, in order: handshake auth { token },
//     "Authorization: Bearer <token>", or the httpOnly "swasth-token"
//     cookie (same-origin via Caddy /realtime, so browsers send it on the
//     websocket handshake without client changes).
//   * Rooms are derived ONLY from verified token claims:
//       user:<userId>, role:<role>, pharmacy:<pharmacyId> (if present),
//       doctor:<doctorId> / patient:<patientId> (if present).
//     Client-supplied identity ("register" with userId/role, or subscribing
//     to user:/role:/pharmacy:/doctor:/patient: channels) is ignored/rejected.
//   * order:/ticket:/request: channels require a per-channel GRANT:
//     the API checks participation in the DB and mints a short-lived
//     HMAC token binding userId + channel + expiry (see
//     POST /api/v1/orders/[id]/channel-grant). Clients subscribe with
//     socket.emit('subscribe', { channel, grant }). Knowing an order id
//     alone is no longer enough to listen. Ticket/request grants need
//     equivalent API endpoints (support/medicine-requests) — until then
//     those subscribes fail closed.
//
// Relay (backend -> realtime broadcast) requires header
//   x-relay-secret: <REALTIME_RELAY_SECRET>
// and binds to loopback only. In production it FAILS CLOSED when
// REALTIME_RELAY_SECRET is unset; in dev it warns and allows.
//
// Required env (see .env.example):
//   JWT_SECRET             (required, must match the Next.js app)
//   REALTIME_RELAY_SECRET  (required in production, must match the app)
//   REALTIME_CHANNEL_GRANT_SECRET  grant HMAC secret (falls back to
//     JWT_SECRET; must match the Next.js app). Without either, channel
//     subscribes are rejected (fail closed).
//   ALLOWED_ORIGINS        comma-separated CORS origins
//                          (dev default: http://localhost:3000,http://127.0.0.1:3000;
//                           set to the public origin in production)
//   REDIS_URL             optional; enables Socket.IO Redis adapter for
//                         multi-instance fan-out (needs @socket.io/redis-adapter
//                         + ioredis installed here). REALTIME_REQUIRE_REDIS=1
//                         makes a missing adapter fatal instead of a warning.
//   REALTIME_HOST / REALTIME_PORT   socket bind (default 127.0.0.1:3003)
//   REALTIME_RELAY_HOST / REALTIME_RELAY_PORT  relay bind (default 127.0.0.1:3004)
// ---------------------------------------------------------------------------

const IS_PROD = process.env.NODE_ENV === 'production'
const JWT_SECRET = process.env.JWT_SECRET || ''
const RELAY_SECRET = process.env.REALTIME_RELAY_SECRET
const GRANT_SECRET = process.env.REALTIME_CHANNEL_GRANT_SECRET || JWT_SECRET || ''

if (!JWT_SECRET) {
  console.error(
    '[realtime] JWT_SECRET is not set — all socket connections will be REJECTED. ' +
      'Set JWT_SECRET to the same value as the Next.js app.'
  )
}
if (!RELAY_SECRET) {
  if (IS_PROD) {
    console.error(
      '[realtime] REALTIME_RELAY_SECRET is not set in production — relay requests will be REJECTED (fail closed).'
    )
  } else {
    console.warn(
      '[realtime] WARNING: REALTIME_RELAY_SECRET is not set — relay is unauthenticated in dev. Set it before deploying.'
    )
  }
}

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  process.env.ALLOWED_ORIGIN ||
  'http://localhost:3000,http://127.0.0.1:3000'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

// ---------- JWT verification (HS256, no extra dependency) ----------
interface SessionClaims {
  userId: string
  role: string
  pharmacyId?: string
  doctorId?: string
  patientId?: string
  iss?: string
  exp?: number
}

function base64UrlDecode(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
}

function verifyJwt(token: string): SessionClaims | null {
  if (!JWT_SECRET || !token) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [headerB64, payloadB64, signatureB64] = parts
  try {
    const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'))
    if (header.alg !== 'HS256') return null

    const expected = createHmac('sha256', JWT_SECRET)
      .update(`${headerB64}.${payloadB64}`)
      .digest()
    const actual = base64UrlDecode(signatureB64)
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return null
    }

    const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'))
    if (payload.iss !== 'swasth') return null
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) return null
    if (!payload.userId || !payload.role) return null
    return payload as SessionClaims
  } catch {
    return null
  }
}

function tokenFromHandshake(handshake: {
  auth?: Record<string, unknown>
  headers?: Record<string, string | string[] | undefined>
}): string {
  const authToken = handshake.auth?.token
  if (typeof authToken === 'string' && authToken) return authToken

  const authHeader = handshake.headers?.authorization
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length)
  }

  const cookie = handshake.headers?.cookie
  if (typeof cookie === 'string') {
    for (const part of cookie.split(';')) {
      const [name, ...rest] = part.trim().split('=')
      if (name === 'swasth-token') return decodeURIComponent(rest.join('='))
    }
  }
  return ''
}

// ---------- Socket.io server (default 127.0.0.1:3003, exposed via Caddy /realtime) ----------
const httpServer = createServer()
const io = new Server(httpServer, {
  path: '/',
  cors: {
    origin: ALLOWED_ORIGINS,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
})

// ---------- Optional Redis adapter (multi-instance fan-out, partition E) ----------
// Single instance: in-memory adapter, rooms are process-local — correct.
// Multiple realtime instances behind a load balancer REQUIRE the Socket.IO
// Redis adapter, otherwise a relay POST landing on instance A never reaches
// sockets connected to instance B. Wiring is env-gated by REDIS_URL and the
// packages are loaded dynamically because they are NOT yet dependencies of
// this mini-service (package.json has only socket.io; adding deps is an
// integrator step — see ruralapp-180d-parts/E/notes.md):
//   bun add @socket.io/redis-adapter ioredis   (in mini-services/realtime-service)
// Behaviour:
//   REDIS_URL unset                 -> in-memory, log line says so.
//   REDIS_URL set, packages present -> Redis adapter attached before listen.
//   REDIS_URL set, packages absent  -> loud warning + in-memory, UNLESS
//     REALTIME_REQUIRE_REDIS=1, which exits(1) (fail closed: a fleet that
//     silently splits rooms is worse than a crash-looping deploy).
// Load-balancer note: with the adapter, polling transport still needs
// sticky sessions (or websocket-only) — adapter alone does not fix that.
async function attachRedisAdapterIfConfigured(): Promise<void> {
  const redisUrl = process.env.REDIS_URL
  if (!redisUrl) {
    console.log('[realtime] REDIS_URL unset — in-memory adapter (single instance only)')
    return
  }
  try {
    // Variable specifiers: typecheck-safe without the packages installed,
    // resolved at runtime only when REDIS_URL is set.
    const adapterSpec = '@socket.io/redis-adapter'
    const redisSpec = 'ioredis'
    const { createAdapter } = await import(adapterSpec)
    const { default: Redis } = await import(redisSpec)
    const pubClient = new Redis(redisUrl, { maxRetriesPerRequest: 1 })
    const subClient = pubClient.duplicate()
    pubClient.on('error', (e: Error) => console.error(`[realtime] redis pub error: ${e.message}`))
    subClient.on('error', (e: Error) => console.error(`[realtime] redis sub error: ${e.message}`))
    io.adapter(createAdapter(pubClient, subClient))
    console.log('[realtime] Redis adapter attached (multi-instance fan-out enabled)')
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (process.env.REALTIME_REQUIRE_REDIS === '1') {
      console.error(
        `[realtime] REDIS_URL is set and REALTIME_REQUIRE_REDIS=1 but the Redis adapter ` +
          `could not be loaded (${msg}). Install @socket.io/redis-adapter + ioredis in ` +
          'mini-services/realtime-service. Exiting (fail closed).'
      )
      process.exit(1)
    }
    console.warn(
      `[realtime] WARNING: REDIS_URL is set but the Redis adapter could not be loaded (${msg}). ` +
        'Falling back to in-memory adapter — rooms will NOT span instances. ' +
        'Install @socket.io/redis-adapter + ioredis, or set REALTIME_REQUIRE_REDIS=1 to fail closed.'
    )
  }
}
await attachRedisAdapterIfConfigured()

interface ClientMeta {
  userId: string
  role: string
  rooms: Set<string>
}
const clients = new Map<string, ClientMeta>()

// Authenticate every connection before it is accepted.
io.use((socket, next) => {
  const claims = verifyJwt(tokenFromHandshake(socket.handshake))
  if (!claims) {
    next(new Error('unauthorized'))
    return
  }
  socket.data.claims = claims
  next()
})

// Channels a client may subscribe to itself (with a valid grant).
// Identity channels (user:/role:/pharmacy:/doctor:/patient:) are
// server-derived only.
const CLIENT_SUBSCRIBABLE = /^(order|ticket|request):[A-Za-z0-9_-]+$/

// Grant format: v1.<base64url({sub, channel, exp})>.<base64url(hmac)>
// HMAC-SHA256 over `v1.<payload>` with GRANT_SECRET. The grant must name
// this socket's user and the exact channel, and be unexpired.
function verifyChannelGrant(grant: unknown, userId: string, channel: string): boolean {
  if (!GRANT_SECRET || typeof grant !== 'string') return false
  const parts = grant.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return false
  const expected = createHmac('sha256', GRANT_SECRET)
    .update(`v1.${parts[1]}`)
    .digest()
  const actual = Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false
  try {
    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'))
    return (
      payload.sub === userId &&
      payload.channel === channel &&
      typeof payload.exp === 'number' &&
      payload.exp * 1000 > Date.now()
    )
  } catch {
    return false
  }
}

io.on('connection', (socket) => {
  const claims = socket.data.claims as SessionClaims
  const rooms = new Set<string>()
  const join = (room: string) => {
    socket.join(room)
    rooms.add(room)
  }
  join(`user:${claims.userId}`)
  join(`role:${claims.role}`)
  if (claims.pharmacyId) join(`pharmacy:${claims.pharmacyId}`)
  if (claims.doctorId) join(`doctor:${claims.doctorId}`)
  if (claims.patientId) join(`patient:${claims.patientId}`)

  clients.set(socket.id, { userId: claims.userId, role: claims.role, rooms })
  console.log(`[realtime] connected: ${socket.id} user=${claims.userId} role=${claims.role}`)

  // Legacy client event: identity now comes from the verified JWT only.
  // Any userId/role in the payload is ignored.
  socket.on('register', () => {
    console.warn(`[realtime] ignoring client-supplied register from ${socket.id} (identity is token-derived)`)
  })

  socket.on('subscribe', (request: string | { channel?: string; grant?: string }) => {
    const channel = typeof request === 'string' ? request : request?.channel
    const grant = typeof request === 'string' ? undefined : request?.grant
    if (typeof channel !== 'string' || !CLIENT_SUBSCRIBABLE.test(channel)) {
      console.warn(`[realtime] rejected subscribe to "${String(channel)}" from ${socket.id}`)
      return
    }
    if (!verifyChannelGrant(grant, claims.userId, channel)) {
      console.warn(
        `[realtime] rejected subscribe to "${channel}" from ${socket.id} (missing/invalid channel grant)`
      )
      socket.emit('subscribe:error', { channel, error: 'channel grant required' })
      return
    }
    socket.join(channel)
    clients.get(socket.id)?.rooms.add(channel)
  })

  socket.on('unsubscribe', (channel: string) => {
    if (typeof channel !== 'string' || !CLIENT_SUBSCRIBABLE.test(channel)) return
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

const SOCKET_HOST = process.env.REALTIME_HOST || '127.0.0.1'
const SOCKET_PORT = Number(process.env.REALTIME_PORT || 3003)
httpServer.listen(SOCKET_PORT, SOCKET_HOST, () => {
  console.log(`[realtime] socket.io listening on ${SOCKET_HOST}:${SOCKET_PORT}`)
})

// ---------- Internal relay HTTP server (loopback only, default :3004) ----------
// Next.js API routes POST here to broadcast events to subscribed clients.
// Requires x-relay-secret. Never exposed via Caddy.
function relayAuthorized(req: IncomingMessage): boolean {
  if (!RELAY_SECRET) return !IS_PROD // fail closed in prod, warn+allow in dev
  const provided = req.headers['x-relay-secret']
  if (typeof provided !== 'string') return false
  const a = Buffer.from(provided)
  const b = Buffer.from(RELAY_SECRET)
  return a.length === b.length && timingSafeEqual(a, b)
}

const MAX_RELAY_BODY_BYTES = 64 * 1024

const relayServer = createServer((req: IncomingMessage, res: ServerResponse) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ status: 'ok', connections: clients.size }))
    return
  }
  if (req.method === 'POST' && req.url === '/relay') {
    if (!relayAuthorized(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: 'unauthorized' }))
      return
    }
    let body = ''
    let tooLarge = false
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > MAX_RELAY_BODY_BYTES) tooLarge = true
    })
    req.on('end', () => {
      if (tooLarge) {
        res.writeHead(413, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: 'payload too large' }))
        return
      }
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

const RELAY_HOST = process.env.REALTIME_RELAY_HOST || '127.0.0.1'
const RELAY_PORT = Number(process.env.REALTIME_RELAY_PORT || 3004)
relayServer.listen(RELAY_PORT, RELAY_HOST, () => {
  console.log(`[realtime] relay listening on ${RELAY_HOST}:${RELAY_PORT} (internal only)`)
})

process.on('SIGTERM', () => { httpServer.close(); relayServer.close(); process.exit(0) })
process.on('SIGINT', () => { httpServer.close(); relayServer.close(); process.exit(0) })
