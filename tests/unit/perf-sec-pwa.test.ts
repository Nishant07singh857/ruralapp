// Perf/security/PWA hardening guards (21-layers slice): manifest icons
// must resolve, security headers must stay, API proxy defaults must hold,
// font fetch mapping must cover every @font-face in globals-base.css.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import nextConfig from '../../next.config'
import { renderPwaIcon } from '@/lib/pwa-icon'
import { clientIp } from '@/lib/client-ip'
import { proxy } from '@/proxy'
import { FONT_FAMILIES, parseFontCss } from '../../scripts/fetch-fonts.mjs'

const root = join(__dirname, '..', '..')

describe('PWA manifest icons resolve (no 404 installability)', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'))
  it('every manifest icon is a public file or a rendered route', () => {
    for (const icon of manifest.icons) {
      const pub = join(root, 'public', icon.src)
      const route = join(root, 'src/app', icon.src, 'route.ts')
      expect(existsSync(pub) || existsSync(route), icon.src).toBe(true)
    }
  })
  it('rendered PNGs are real PNGs at the declared size', async () => {
    for (const [size, maskable] of [[192, false], [512, false], [512, true], [180, false]] as const) {
      const png = await renderPwaIcon(size, maskable)
      expect(png.subarray(1, 4).toString()).toBe('PNG')
      const meta = await sharp(png).metadata()
      expect(meta.width).toBe(size)
      expect(meta.height).toBe(size)
    }
  })
})

describe('security + cache headers (next.config)', () => {
  it('keeps CSP/HSTS/frame/COOP and immutable static caching', async () => {
    const rules = await nextConfig.headers!()
    const all = rules.find((r) => r.source === '/:path*')!
    const byKey = Object.fromEntries(all.headers.map((h) => [h.key, h.value]))
    expect(byKey['Content-Security-Policy']).toContain("default-src 'self'")
    expect(byKey['Content-Security-Policy']).toContain("frame-ancestors 'none'")
    expect(byKey['Content-Security-Policy']).toContain("object-src 'none'")
    expect(byKey['Strict-Transport-Security']).toContain('max-age=63072000')
    expect(byKey['X-Frame-Options']).toBe('DENY')
    expect(byKey['X-Content-Type-Options']).toBe('nosniff')
    expect(byKey['Cross-Origin-Opener-Policy']).toBe('same-origin-allow-popups')
    const statik = rules.find((r) => r.source === '/_next/static/:path*')!
    expect(statik.headers[0].value).toContain('immutable')
    const sw = rules.find((r) => r.source === '/sw.js')!
    expect(sw.headers[0].value).toBe('no-cache')
  })
})

describe('API proxy defaults', () => {
  const req = (path: string, method = 'GET', ip = '203.0.113.9') =>
    new NextRequest(`http://localhost${path}`, {
      method,
      headers: { 'x-forwarded-for': ip },
    })
  it('ALL API responses are no-store, incl. public catalogue (HIGH 25)', async () => {
    const phi = await proxy(req('/api/v1/orders'))
    expect(phi.headers.get('cache-control')).toBe('no-store')
    const pub = await proxy(req('/api/v1/medicines'))
    expect(pub.headers.get('cache-control')).toBe('no-store')
    const health = await proxy(req('/api/v1/health'))
    expect(health.headers.get('cache-control')).toBe('no-store')
  })
  it('mutating routes get a per-IP ceiling (429 + Retry-After)', async () => {
    process.env.API_MUTATION_RATE_LIMIT = '3'
    try {
      const ip = '198.51.100.77'
      for (let i = 0; i < 3; i++) {
        expect((await proxy(req('/api/v1/reviews', 'POST', ip))).status).not.toBe(429)
      }
      const blocked = await proxy(req('/api/v1/reviews', 'POST', ip))
      expect(blocked.status).toBe(429)
      expect(blocked.headers.get('retry-after')).toBeTruthy()
      expect(blocked.headers.get('cache-control')).toBe('no-store')
    } finally {
      delete process.env.API_MUTATION_RATE_LIMIT
    }
  })
  it('webhooks are exempt from the mutation ceiling', async () => {
    process.env.API_MUTATION_RATE_LIMIT = '1'
    try {
      const ip = '198.51.100.78'
      for (let i = 0; i < 3; i++) {
        expect((await proxy(req('/api/v1/payments/webhook', 'POST', ip))).status).not.toBe(429)
      }
    } finally {
      delete process.env.API_MUTATION_RATE_LIMIT
    }
  })
})

describe('clientIp trusted hops', () => {
  it('defaults to proxy-appended entry; hops=2 behind two proxies', () => {
    const h = new Headers({ 'x-forwarded-for': '1.2.3.4, 203.0.113.5' })
    // Default 1 trusted proxy: rightmost (proxy-appended) wins over spoof.
    expect(clientIp(h)).toBe('203.0.113.5')
    process.env.TRUSTED_PROXY_HOPS = '2'
    try {
      expect(
        clientIp(new Headers({ 'x-forwarded-for': '1.2.3.4, 203.0.113.5, 10.0.0.1' })),
      ).toBe('203.0.113.5')
    } finally {
      delete process.env.TRUSTED_PROXY_HOPS
    }
    expect(clientIp(new Headers())).toBe('anon')
  })
})

describe('font fetch covers globals-base.css @font-face', () => {
  it('every declared woff2 maps to a fetched family', () => {
    const css = readFileSync(join(root, 'src/app/globals-base.css'), 'utf8')
    const files = [...css.matchAll(/url\("\/fonts\/noto-([\w-]+)-400\.woff2"\)/g)].map((m) => m[1])
    expect(files.length).toBeGreaterThanOrEqual(9)
    expect(css).toContain('/fonts/inter-latin-var.woff2')
    for (const script of files) expect(FONT_FAMILIES[script], script).toBeTruthy()
  })
  it('parses css2 subset blocks', () => {
    const parsed = parseFontCss(
      "/* devanagari */ @font-face { font-weight: 400; src: url(https://fonts.gstatic.com/x.woff2) format('woff2'); }",
    )
    expect(parsed.devanagari[400]).toContain('.woff2')
  })
})
