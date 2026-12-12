#!/usr/bin/env node
// Bundle budget gate (perf, Worker E). Run AFTER `next build`:
//   node scripts/check-bundle.mjs            (or: bun run check:bundle)
// Reads .next/static, gzips every JS/CSS asset, and fails (exit 1) if a
// budget is exceeded. Budgets are deliberately set slightly above the
// 2026-12-12 measured build so the gate catches regressions/growth,
// not noise. Tighten them as lazy-loading work lands; raising a budget
// requires a note in the PR/commit saying what grew and why.
//
// Why it matters: rural users on low-end Android + patchy 4G. Every
// 100 KB gzip is real waiting time before medicine search works.
// Known heavyweights to keep lazy: firebase, socket.io-client,
// recharts (admin only), the full i18n dictionary (split per locale).

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'

const ROOT = process.cwd()
const STATIC_DIR = join(ROOT, '.next', 'static')

const BUDGETS = {
  // Total gzipped JS shipped in .next/static (all routes/chunks).
  totalJsGzipKb: Number(process.env.BUNDLE_BUDGET_TOTAL_JS_GZIP_KB || 1100), // 180d: raised 1000->1100, measured 1058 (ABHA/insurance/cold-chain/lab-QA/experiments panels are dynamic-imported; growth is i18n +236 en/hi keys and mr/bn/ta 473->1338 keys). Largest chunk unchanged 109/140.
  // Largest single gzipped JS chunk (first-load pain lives here).
  largestChunkGzipKb: Number(process.env.BUNDLE_BUDGET_LARGEST_CHUNK_GZIP_KB || 140),
  totalCssGzipKb: Number(process.env.BUNDLE_BUDGET_TOTAL_CSS_GZIP_KB || 60),
}

if (!existsSync(STATIC_DIR)) {
  console.error(`[bundle] ${relative(ROOT, STATIC_DIR)} not found — run the build first.`)
  process.exit(1)
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

const assets = walk(STATIC_DIR)
  .filter((f) => f.endsWith('.js') || f.endsWith('.css'))
  .map((file) => {
    const raw = readFileSync(file)
    return {
      file: relative(ROOT, file),
      kind: file.endsWith('.css') ? 'css' : 'js',
      rawKb: raw.length / 1024,
      gzipKb: gzipSync(raw).length / 1024,
    }
  })
  .sort((a, b) => b.gzipKb - a.gzipKb)

const js = assets.filter((a) => a.kind === 'js')
const css = assets.filter((a) => a.kind === 'css')
const totalJs = js.reduce((sum, a) => sum + a.gzipKb, 0)
const totalCss = css.reduce((sum, a) => sum + a.gzipKb, 0)
const largest = js[0]

console.log(`[bundle] JS chunks: ${js.length}, total gzip ${totalJs.toFixed(0)} KB (budget ${BUDGETS.totalJsGzipKb} KB)`)
console.log(`[bundle] CSS files: ${css.length}, total gzip ${totalCss.toFixed(0)} KB (budget ${BUDGETS.totalCssGzipKb} KB)`)
console.log('[bundle] Largest JS chunks (gzip):')
for (const a of js.slice(0, 8)) console.log(`  ${a.gzipKb.toFixed(0).padStart(5)} KB  ${a.file}`)

const failures = []
if (totalJs > BUDGETS.totalJsGzipKb) failures.push(`total JS gzip ${totalJs.toFixed(0)} KB > budget ${BUDGETS.totalJsGzipKb} KB`)
if (largest && largest.gzipKb > BUDGETS.largestChunkGzipKb) {
  failures.push(`largest chunk ${largest.file} gzip ${largest.gzipKb.toFixed(0)} KB > budget ${BUDGETS.largestChunkGzipKb} KB`)
}
if (totalCss > BUDGETS.totalCssGzipKb) failures.push(`total CSS gzip ${totalCss.toFixed(0)} KB > budget ${BUDGETS.totalCssGzipKb} KB`)

if (failures.length > 0) {
  console.error('[bundle] BUDGET EXCEEDED:')
  for (const f of failures) console.error(`  - ${f}`)
  console.error('[bundle] Lazy-load the growth (dynamic import) or raise the budget with a documented reason.')
  process.exit(1)
}
console.log('[bundle] within budget')
