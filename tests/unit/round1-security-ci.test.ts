import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'fs'
import path from 'path'

import { resolveOrderItemPrice } from '@/lib/order-security'
import {
  sniffUploadKind,
  validateAndSanitiseUpload,
  AUDIO_UPLOAD_KINDS,
} from '@/lib/upload-validation'

const root = path.resolve(__dirname, '../..')
const src = (p: string) => readFileSync(path.join(root, p), 'utf8')

// Round-1 fixes for AI-KAIN audit items 37/27/41/43 (CI), 10 (non-catalogue
// client price), 24 (admin page server guard), 19 (upload validator on all
// routes), 3 + 7 (README/map ASHA, ASHA loading.tsx).

describe('item 10: non-catalogue item can never be client-priced', () => {
  it('negative: client names ₹1 for an unknown medicine -> hard reject', () => {
    expect(resolveOrderItemPrice({ serverPricePaise: null, clientPricePaise: 100n }))
      .toEqual({ ok: false, code: 'NON_CATALOGUE_ITEM' })
  })
  it('negative: no client price either -> still reject (no price source)', () => {
    expect(resolveOrderItemPrice({ serverPricePaise: null, clientPricePaise: null }).ok).toBe(false)
  })
  it('server price wins; matching/absent client price is fine', () => {
    expect(resolveOrderItemPrice({ serverPricePaise: 5000n, clientPricePaise: 5000n }))
      .toEqual({ ok: true, pricePaise: 5000n })
    expect(resolveOrderItemPrice({ serverPricePaise: 5000n, clientPricePaise: null }))
      .toEqual({ ok: true, pricePaise: 5000n })
  })
  it('client price differing from server price -> PRICE_MISMATCH', () => {
    expect(resolveOrderItemPrice({ serverPricePaise: 5000n, clientPricePaise: 100n }))
      .toEqual({ ok: false, code: 'PRICE_MISMATCH' })
  })
  it('orders/create wires the hard gate and never trusts client pricePaise', () => {
    const route = src('src/app/api/v1/orders/create/route.ts')
    expect(route).toContain('resolveOrderItemPrice')
    expect(route).toContain('serverPricePaise: null')
    expect(route).not.toContain('unitPricePaise = BigInt(it.pricePaise)')
    expect(route).not.toContain('pricePaise required for non-catalogue items')
    expect(route).not.toContain('mrpPaise = BigInt(it.mrpPaise)')
  })
})

describe('item 19: one upload validator, audio + CSV kinds included', () => {
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 1)])
  const m4a = Buffer.concat([
    Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A ', 'latin1'), Buffer.alloc(32, 2),
  ])
  const mp4Video = Buffer.concat([
    Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(32, 2),
  ])

  it('sniffs audio magic bytes; video mp4 is not audio', () => {
    expect(sniffUploadKind(webm)).toBe('webm')
    expect(sniffUploadKind(m4a)).toBe('m4a')
    expect(sniffUploadKind(mp4Video)).toBeNull()
    expect(sniffUploadKind(Buffer.from('OggS' + 'x'.repeat(32)))).toBe('ogg')
    expect(sniffUploadKind(Buffer.from('ID3' + 'x'.repeat(32)))).toBe('mp3')
  })

  it('audio accepted only when the route opts in (document default rejects)', async () => {
    const asAudio = await validateAndSanitiseUpload({
      buffer: webm, fileName: 'recording.webm', declaredContentType: 'audio/webm;codecs=opus',
      maxBytes: 1024 * 1024, allowed: AUDIO_UPLOAD_KINDS,
    })
    expect(asAudio.ok).toBe(true)
    const asDocument = await validateAndSanitiseUpload({
      buffer: webm, fileName: 'recording.webm', declaredContentType: 'audio/webm',
      maxBytes: 1024 * 1024,
    })
    expect(asDocument.ok).toBe(false)
  })

  it('negative: exe renamed .webm and declared-type lies are rejected', async () => {
    const exe = Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.alloc(64, 3)])
    expect((await validateAndSanitiseUpload({
      buffer: exe, fileName: 'voice.webm', declaredContentType: 'audio/webm',
      maxBytes: 1024 * 1024, allowed: AUDIO_UPLOAD_KINDS,
    })).ok).toBe(false)
    expect((await validateAndSanitiseUpload({
      buffer: webm, fileName: 'voice.webm', declaredContentType: 'audio/mpeg',
      maxBytes: 1024 * 1024, allowed: AUDIO_UPLOAD_KINDS,
    })).ok).toBe(false)
  })

  it('csv: real text passes, binary renamed .csv fails', async () => {
    const csv = Buffer.from('medicineName,quantity\nParacetamol,10\n')
    expect(sniffUploadKind(csv)).toBe('csv')
    expect((await validateAndSanitiseUpload({
      buffer: csv, fileName: 'stock.csv', declaredContentType: 'application/vnd.ms-excel',
      maxBytes: 1024 * 1024, allowed: ['csv'],
    })).ok).toBe(true)
    const xlsx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(64, 0)])
    expect((await validateAndSanitiseUpload({
      buffer: xlsx, fileName: 'stock.csv', declaredContentType: 'text/csv',
      maxBytes: 1024 * 1024, allowed: ['csv'],
    })).ok).toBe(false)
    // CSV must not slip into a document route either.
    expect((await validateAndSanitiseUpload({
      buffer: csv, fileName: 'stock.csv', declaredContentType: 'text/csv',
      maxBytes: 1024 * 1024,
    })).ok).toBe(false)
  })

  it('all 12 multipart upload routes use the shared validator', () => {
    const apiDir = path.join(root, 'src/app/api')
    const routeFiles: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) walk(p)
        else if (e.name === 'route.ts') routeFiles.push(p)
      }
    }
    walk(apiDir)
    // File-upload routes = multipart routes that read a File field (a
    // formData route without files, e.g. unsubscribe, is not an upload).
    const uploadRoutes = routeFiles.filter((f) => {
      const s = readFileSync(f, 'utf8')
      return s.includes('formData') && /instanceof[ (]File/.test(s)
    })
    expect(uploadRoutes.length).toBe(12)
    for (const f of uploadRoutes) {
      expect(readFileSync(f, 'utf8'), path.relative(root, f)).toContain('validateAndSanitiseUpload')
    }
  })

  it('delivery proof-photo no longer trusts client type/extension', () => {
    const route = src('src/app/api/v1/delivery/orders/[id]/proof-photo/route.ts')
    expect(route).toContain('IMAGE_UPLOAD_KINDS')
    expect(route).toContain('validated.upload.body')
    expect(route).not.toContain("file.type.startsWith('image/')")
    expect(route).not.toContain('CONTENT_TYPES')
  })
})

describe('item 24: admin page server guard', () => {
  it('admin/layout.tsx verifies session + role on the server', () => {
    const layout = src('src/app/admin/layout.tsx')
    expect(layout).toContain('getSession')
    expect(layout).toContain('ADMIN_ROLES')
    expect(layout).toContain("redirect('/login?next=%2Fadmin')")
    expect(layout).toContain('homePathForRole')
    expect(layout).not.toContain("'use client'")
  })
})

describe('items 3 + 7: ASHA in README/map + loading skeleton', () => {
  it('README role map includes ASHA', () => {
    const readme = src('README.md')
    expect(readme).toContain('ASHA_WORKER')
    expect(readme).toContain('`/asha`')
    expect(readme).toContain('src/components/app/asha/')
  })
  it('asha/loading.tsx exists with the panel skeleton', () => {
    expect(existsSync(path.join(root, 'src/app/asha/loading.tsx'))).toBe(true)
    expect(src('src/app/asha/loading.tsx')).toContain('PanelRouteSkeleton')
  })
})

describe('items 37/27/41/43: CI workflow active and runnable', () => {
  const ci = () => src('.github/workflows/ci.yml')
  it('workflow exists with audit, test DB, gates; docs file is a pointer', () => {
    const yml = ci()
    for (const needle of [
      'bun audit', // package audit (27)
      'postgres:16', // throwaway test DB (41)
      'DIRECT_URL', // schema requires it; missing = CI cannot migrate
      'bun run typecheck', 'bun run lint', 'bun run test', 'bun run build',
      'bun run check:bundle', // bundle gate (43)
      '@lhci/cli', // Lighthouse gate (43)
      'bun-version: 1.4.4', // pinned to packageManager, not latest
      'gitleaks',
    ]) {
      expect(yml, needle).toContain(needle)
    }
    expect(src('docs/CI_WORKFLOW.yml')).toContain('.github/workflows/ci.yml')
  })
  it('needs no real secrets (only the default GITHUB_TOKEN)', () => {
    const refs = ci().match(/secrets\.[A-Z_]+/g) ?? []
    expect(refs).toEqual(['secrets.GITHUB_TOKEN'])
  })
  it('bundle gate is a documented ratchet, home budget untouched', () => {
    // CI uses script defaults (no divergent env override); measured
    // numbers documented in ci.yml comments + docs/PERF_10OF10.md.
    expect(ci()).toContain('check:bundle')
    expect(src('scripts/check-bundle.mjs')).toContain('|| 1930') // re-baselined 2026-12-28 after recharts removal, reason in script
    expect(src('scripts/check-bundle.mjs')).toContain('|| 300')
  })
})
