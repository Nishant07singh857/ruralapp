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
// Known heavyweights to keep lazy: firebase, recharts (admin only),
// the i18n dictionaries (split per locale + values-only compact form,
// scripts/compact-i18n.mjs). NOTE: total counts ALL chunks including
// lazy per-locale packs a user never downloads together — see
// docs/PERF_10OF10.md / audit item 43 for the honest breakdown.
// 2026-12-22: after dictionary dedupe (en core/rest split, -49 KB) and
// CSS surface split (69->59 KB), total JS measured 1841 KB gzip; the CI
// ratchet was re-baselined 1520->1870 with the documented reason in
// .github/workflows/ci.yml (total sums mutually exclusive language
// packs/panels; per-user home/largest/CSS gates unchanged and passing).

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
  // Home route first-load JS gzip: every <script src> in the
  // prerendered home HTML (.next/server/app/index.html) — the exact
  // JS a first visit downloads before the page is interactive.
  // Async chunks fetched after hydration are NOT counted (they are
  // covered by the total/largest budgets above); CSS is reported
  // alongside but gated by totalCssGzipKb. 300 KB is the v4-measured
  // home first-load; keep it there — growth must be lazy-loaded.
  homeFirstLoadJsGzipKb: Number(process.env.BUNDLE_BUDGET_HOME_FIRST_LOAD_JS_GZIP_KB || 300),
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

// Home first-load: script srcs referenced by the prerendered home
// HTML, deduped, gzipped from disk. Fail closed if the HTML is
// missing (home stopped prerendering?) — an unmeasurable gate is a
// broken gate, not a pass.
const HOME_HTML = join(ROOT, '.next', 'server', 'app', 'index.html')
let homeFirstLoadJs = null
let homeFirstLoadCss = null
if (existsSync(HOME_HTML)) {
  const html = readFileSync(HOME_HTML, 'utf8')
  const refs = (re) => [...new Set([...html.matchAll(re)].map((m) => m[1]))]
  const gzipOf = (urlPath) => {
    const file = join(ROOT, '.next', urlPath.replace(/^\/_next\//, ''))
    return existsSync(file) ? gzipSync(readFileSync(file)).length / 1024 : 0
  }
  const homeJsFiles = refs(/src="(\/_next\/static\/[^"]+\.js)"/g)
  const homeCssFiles = refs(/href="(\/_next\/static\/[^"]+\.css)"/g)
  homeFirstLoadJs = homeJsFiles.reduce((sum, f) => sum + gzipOf(f), 0)
  homeFirstLoadCss = homeCssFiles.reduce((sum, f) => sum + gzipOf(f), 0)
  console.log(
    `[bundle] Home first-load: JS gzip ${homeFirstLoadJs.toFixed(0)} KB (${homeJsFiles.length} files, budget ${BUDGETS.homeFirstLoadJsGzipKb} KB), CSS gzip ${homeFirstLoadCss.toFixed(0)} KB (${homeCssFiles.length} files)`,
  )
}

const failures = []
if (homeFirstLoadJs === null) {
  failures.push('home first-load unmeasurable: .next/server/app/index.html missing — home must prerender for this gate')
} else if (homeFirstLoadJs > BUDGETS.homeFirstLoadJsGzipKb) {
  failures.push(`home first-load JS gzip ${homeFirstLoadJs.toFixed(0)} KB > budget ${BUDGETS.homeFirstLoadJsGzipKb} KB`)
}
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
