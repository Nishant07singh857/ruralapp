import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'fs'
import path from 'path'
import sharp from 'sharp'
import { queryKeys } from '@/lib/query/keys'
import { makeQueryClient, clearQueryCache } from '@/lib/query/client'
import { renderPwaIcon } from '@/lib/pwa-icon'
import { clearPerUserLocalStorage } from '@/lib/client-session'

const root = path.resolve(__dirname, '../..')
const src = (p: string) => readFileSync(path.join(root, p), 'utf8')

describe('HIGH25 manifest icons resolve', () => {
  it('every manifest icon is a public file or an app icon route', () => {
    const manifest = JSON.parse(src('public/manifest.webmanifest'))
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3)
    for (const icon of manifest.icons) {
      const inPublic = existsSync(path.join(root, 'public', icon.src))
      const asRoute = existsSync(path.join(root, 'src/app', icon.src, 'route.ts'))
      expect(inPublic || asRoute, `${icon.src} must resolve`).toBe(true)
    }
    // Installability needs real 192 + 512 PNGs.
    const sizes = manifest.icons.map((i: any) => i.sizes)
    expect(sizes).toContain('192x192')
    expect(sizes).toContain('512x512')
  })

  it('icon routes render real PNGs at the declared size', async () => {
    for (const size of [192, 512]) {
      const png = await renderPwaIcon(size, false)
      expect(png.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      const meta = await sharp(png).metadata()
      expect(meta.width).toBe(size)
      expect(meta.height).toBe(size)
    }
    const maskable = await renderPwaIcon(512, true)
    expect((await sharp(maskable).metadata()).width).toBe(512)
  })
})

describe('HIGH25 service worker never caches API/per-user responses', () => {
  const sw = src('public/sw.js')
  it('has no API allowlist (coupons/auth/orders excluded)', () => {
    expect(sw).not.toContain('PUBLIC_API_ALLOWLIST')
    expect(sw).not.toMatch(/api\\\/v1\\\/coupons/)
    expect(sw).not.toContain('API_CACHE')
    expect(sw).toContain("url.pathname.startsWith('/api/')")
    expect(sw).toContain('network-only')
  })
  it('cache version bumped so old API caches are purged on activate', () => {
    expect(sw).toContain("CACHE_VERSION = 'v3'")
    expect(sw).toContain('CLEAR_CACHES')
  })
  it('proxy sends no-store on every API response (no coupon exemption)', () => {
    const proxy = src('src/proxy.ts')
    expect(proxy).not.toContain('PUBLIC_CACHEABLE_GET')
    expect(proxy).toContain("res.headers.set('Cache-Control', 'no-store')")
  })
  it('FCM provider registers /sw.js in production (single scope)', () => {
    const provider = src('src/components/app/notifications/fcm-provider.tsx')
    expect(provider).toContain("process.env.NODE_ENV === 'production' ? '/sw.js'")
  })
})

describe('HIGH25 FCM unregister on logout (client + server)', () => {
  it('server: DELETE register-token + logout clears token row', () => {
    const route = src('src/app/api/v1/devices/register-token/route.ts')
    expect(route).toContain('export const DELETE')
    expect(route).toContain('fcmToken: null')
    expect(route).toContain('FCM_TOKEN_UNREGISTERED')
    expect(src('src/app/api/v1/auth/logout/route.ts')).toContain('fcmToken: null')
  })
  it('client: logout unregisters FCM (server + deleteToken)', () => {
    const client = src('src/lib/client-session.ts')
    expect(client).toContain("api.del('/devices/register-token')")
    expect(client).toContain('deleteToken')
    expect(src('src/components/app/layout/topbar.tsx')).toContain('performLogout')
  })
})

describe('HIGH25 user-scoped query keys + cache clear', () => {
  it('PHI keys embed the user id and differ per user', () => {
    expect(queryKeys.orders.list('u1')).toEqual(['orders', 'u1', 'list'])
    expect(queryKeys.orders.list('u1')).not.toEqual(queryKeys.orders.list('u2'))
    expect(queryKeys.prescriptions.list('u1')).toContain('u1')
    expect(queryKeys.profile('u1')).toEqual(['profile', 'u1'])
    expect(queryKeys.notifications.list('u1')).toContain('u1')
    expect(queryKeys.appointments.list('u1')).toContain('u1')
    expect(queryKeys.doctor.prescriptions('u1')).toContain('u1')
    expect(queryKeys.admin.users('u1')).toContain('u1')
    expect(queryKeys.medicines.search('u1', { query: 'x' })).toContain('u1')
    // Invalidation prefixes still nest.
    expect(queryKeys.orders.list('u1')[0]).toBe(queryKeys.orders.all[0])
  })

  it('clearQueryCache drops cached PHI', () => {
    const client = makeQueryClient()
    client.setQueryData(queryKeys.orders.list('u1'), { items: ['secret'] })
    expect(client.getQueryData(queryKeys.orders.list('u1'))).toBeDefined()
    clearQueryCache()
    expect(client.getQueryData(queryKeys.orders.list('u1'))).toBeUndefined()
  })

  it('logout + user switch clear the cache', () => {
    expect(src('src/lib/client-session.ts')).toContain('clearQueryCache()')
    expect(src('src/store/app-store.ts')).toContain('clearQueryCache()')
  })
})

describe('HIGH25 session/cart localStorage hygiene', () => {
  it('store persists only lang/theme (no session/cart PHI)', () => {
    const store = src('src/store/app-store.ts')
    expect(store).toContain('partialize: (s) => ({ lang: s.lang, theme: s.theme })')
    expect(store).toContain('delete persisted.session')
    expect(store).toContain('delete persisted.cart')
  })

  it('clearPerUserLocalStorage removes session/voice/per-user keys, keeps prefs', () => {
    const map = new Map<string, string>([
      ['swasth-session', '{"name":"PHI"}'],
      ['swasth-pending-voice', 'transcript'],
      ['swasth-last-role:u1', 'PATIENT'],
      ['swasth-ui-mode:u1', 'pro'],
      ['swasth-lang-chosen', 'hi'],
      ['swasth-theme', 'dark'],
    ])
    const storage = {
      get length() { return map.size },
      key: (i: number) => [...map.keys()][i] ?? null,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v) },
      removeItem: (k: string) => { map.delete(k) },
      clear: () => map.clear(),
    } as unknown as Storage
    clearPerUserLocalStorage(storage)
    expect([...map.keys()].sort()).toEqual(['swasth-lang-chosen', 'swasth-theme'])
  })

  it('session restored from cookie, not localStorage', () => {
    const client = src('src/lib/client-session.ts')
    expect(client).toContain('restoreSessionFromCookie')
    expect(src('src/components/app/app-shell.tsx')).toContain('restoreSessionFromCookie')
    expect(src('src/lib/api-client.ts')).not.toContain("localStorage.getItem('swasth-store')")
  })
})
