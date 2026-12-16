import { describe, it, expect, beforeEach } from 'vitest'
import { publishBusEvent, subscribeBus, busStats, MAX_SSE_PER_USER } from '@/lib/realtime-bus'
import { mintChannelGrant, verifyChannelGrant } from '@/lib/realtime-grant'
import { pooledDatabaseUrl } from '@/lib/db'

describe('realtime bus (SSE)', () => {
  it('delivers only to subscribed channels', () => {
    const got: unknown[] = []
    const unsub = subscribeBus('u1', ['order:o1'], (e) => got.push(e.payload))
    expect(unsub).not.toBeNull()
    publishBusEvent({ channel: 'order:o1', event: 'order:status', payload: { status: 'CONFIRMED' } })
    publishBusEvent({ channel: 'order:other', event: 'order:status', payload: { status: 'X' } })
    expect(got).toEqual([{ status: 'CONFIRMED' }])
    unsub?.()
    publishBusEvent({ channel: 'order:o1', event: 'order:status', payload: { status: 'Y' } })
    expect(got).toHaveLength(1)
  })

  it('caps connections per user (free-tier guard)', () => {
    const unsubs: Array<(() => void) | null> = []
    for (let i = 0; i < MAX_SSE_PER_USER; i++) {
      unsubs.push(subscribeBus('cap-user', ['user:cap-user'], () => {}))
    }
    expect(unsubs.every(Boolean)).toBe(true)
    expect(subscribeBus('cap-user', ['user:cap-user'], () => {})).toBeNull()
    unsubs.forEach((u) => u?.())
    expect(busStats().connections).toBe(0)
  })
})

describe('channel grant verify (SSE)', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long'
    delete process.env.REALTIME_CHANNEL_GRANT_SECRET
  })

  it('accepts own grant, rejects other user/channel/tamper', async () => {
    const res: any = mintChannelGrant('user-a', 'order:o9')
    const body = await res.json()
    const grant = body.data.grant as string
    expect(verifyChannelGrant(grant, 'user-a', 'order:o9')).toBe(true)
    expect(verifyChannelGrant(grant, 'user-b', 'order:o9')).toBe(false)
    expect(verifyChannelGrant(grant, 'user-a', 'order:other')).toBe(false)
    expect(verifyChannelGrant(grant + 'x', 'user-a', 'order:o9')).toBe(false)
    expect(verifyChannelGrant('', 'user-a', 'order:o9')).toBe(false)
  })
})

describe('pooledDatabaseUrl (Neon free tier)', () => {
  it('caps pool and enables pgbouncer for -pooler host', () => {
    const url = pooledDatabaseUrl(
      'postgresql://u:p@ep-x-pooler.ap-south-1.aws.neon.tech/db?sslmode=require',
    )!
    const parsed = new URL(url)
    expect(parsed.searchParams.get('connection_limit')).toBe('5')
    expect(parsed.searchParams.get('pgbouncer')).toBe('true')
    expect(parsed.searchParams.get('sslmode')).toBe('require')
    expect(parsed.searchParams.get('connect_timeout')).toBe('30')
  })

  it('respects explicit limits and passes through junk', () => {
    const url = pooledDatabaseUrl('postgresql://u:p@localhost:5432/db?connection_limit=20')!
    expect(new URL(url).searchParams.get('connection_limit')).toBe('20')
    expect(pooledDatabaseUrl(undefined)).toBeUndefined()
    expect(pooledDatabaseUrl('not a url')).toBe('not a url')
  })
})

describe('pooledDatabaseUrl Neon channel_binding', () => {
  it('strips channel_binding and forces sslmode for Neon', () => {
    const url = pooledDatabaseUrl('postgresql://u:p@ep-x-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb?channel_binding=require')!
    const parsed = new URL(url)
    expect(parsed.searchParams.has('channel_binding')).toBe(false)
    expect(parsed.searchParams.get('sslmode')).toBe('require')
  })
})

import { sanitizeDbUrl } from '../../scripts/migrate-retry.mjs'
describe('sanitizeDbUrl (migrate)', () => {
  it('preserves channel_binding for Neon WS, drops Prisma-only params', () => {
    const u = new URL(sanitizeDbUrl('postgresql://u:p@ep-x.c-5.ap-southeast-1.aws.neon.tech/neondb?channel_binding=require&connect_timeout=30&pgbouncer=true'))
    expect(u.searchParams.get('channel_binding')).toBe('require')
    expect(u.searchParams.get('sslmode')).toBe('require')
    expect(u.searchParams.has('connect_timeout')).toBe(false)
    expect(u.searchParams.has('pgbouncer')).toBe(false)
  })
  it('adds channel_binding=require when Neon string lacks it', () => {
    const u = new URL(sanitizeDbUrl('postgresql://u:p@ep-x.c-5.ap-southeast-1.aws.neon.tech/neondb'))
    expect(u.searchParams.get('channel_binding')).toBe('require')
  })
})

import { neonWsUrl } from '@/lib/db'
describe('neonWsUrl (runtime adapter)', () => {
  it('preserves channel_binding, strips Prisma-only params', () => {
    const u = new URL(neonWsUrl('postgresql://u:p@ep-x-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require&pgbouncer=true&connection_limit=5&pool_timeout=20&connect_timeout=30'))
    expect(u.searchParams.get('channel_binding')).toBe('require')
    expect(u.searchParams.get('sslmode')).toBe('require')
    for (const k of ['pgbouncer', 'connection_limit', 'pool_timeout', 'connect_timeout'])
      expect(u.searchParams.has(k)).toBe(false)
  })
})

import { isNeonUrl } from '@/lib/db'
describe('isNeonUrl (WebSocket adapter routing)', () => {
  it('routes only neon.tech hosts to the 443 adapter', () => {
    expect(isNeonUrl('postgresql://u:p@ep-x-pooler.c-5.ap-southeast-1.aws.neon.tech/db')).toBe(true)
    expect(isNeonUrl('postgresql://u:p@localhost:5432/db')).toBe(false)
    expect(isNeonUrl(undefined)).toBe(false)
    expect(isNeonUrl('not a url')).toBe(false)
  })
})

import { buildVariants, diag, cleanRaw, endpointId } from '../../scripts/migrate-neon-ws.mjs'
describe('migrate-neon-ws variants + diag', () => {
  const direct = 'postgresql://neondb_owner:npg_secret123@ep-autumn-tooth-bi3kojng.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require'
  const pooled = 'postgresql://neondb_owner:npg_secret123@ep-autumn-tooth-bi3kojng-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'
  it('endpoint id strips pooler', () => {
    expect(endpointId('ep-x-pooler.c-5.aws.neon.tech')).toBe('ep-x')
  })
  it('diag never contains password or password fingerprint', () => {
    const d = diag(direct)
    expect(JSON.stringify(d)).not.toContain('npg_secret123')
    expect(d.pwLen).toBeUndefined()
    expect(d.pwSha8).toBeUndefined()
    expect(d.host).toContain('ep-autumn-tooth-bi3kojng')
  })
  it('cleanRaw strips quotes/space from env paste', () => {
    expect(cleanRaw('  "postgresql://u:p@h/db" ')).toBe('postgresql://u:p@h/db')
  })
  it('variants cover endpoint-option, cb on/off, discrete, pooled (SCRAM only, no cleartext)', () => {
    const v = buildVariants(direct, pooled)
    const names = v.map((x: any) => x.name)
    expect(names).toContain('ws-scram-endpoint-option')
    expect(names).toContain('ws-scram-discrete-params')
    expect(names.some((n: string) => n.includes('cleartext'))).toBe(false)
    expect(names).toContain('ws-scram-pooled-host')
    const first = new URL(v[0].config.connectionString)
    expect(first.searchParams.get('options')).toBe('endpoint=ep-autumn-tooth-bi3kojng')
    expect(first.searchParams.has('channel_binding')).toBe(false)
    const discrete = v.find((x: any) => x.name === 'ws-scram-discrete-params')
    expect(discrete!.config.password).toBe('npg_secret123')
    expect(discrete!.config.options).toBe('endpoint=ep-autumn-tooth-bi3kojng')
  })
  it('neonWsUrl: endpoint option direct only, pooled PgBouncer rejects it', () => {
    expect(new URL(neonWsUrl(direct)).searchParams.get('options')).toBe('endpoint=ep-autumn-tooth-bi3kojng')
    expect(new URL(neonWsUrl(pooled)).searchParams.get('options')).toBeNull()
  })
})
