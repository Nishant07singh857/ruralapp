#!/usr/bin/env node
// Bundle budget gate. Run AFTER `next build`:
//   node scripts/check-bundle.mjs            (or: bun run check:bundle)
// Reads .next/static, gzips every JS/CSS asset, and fails (exit 1) if a
// budget is exceeded. Budgets sit slightly above the last measured
// build so the gate catches regressions/growth, not noise. Tighten
// them as lazy-loading work lands; raising a budget requires a note
// in the PR/commit saying what grew and why.
//
// Why it matters: rural users on low-end Android + patchy 4G. Every
// 100 KB gzip is real waiting time before medicine search works.
// Known heavyweights to keep lazy: firebase, recharts (admin only),
// the i18n dictionaries (split per locale + values-only compact form,
// scripts/compact-i18n.mjs). NOTE: total counts ALL chunks including
// lazy per-locale packs a user never downloads together — the
// per-route first-load gates below are the per-user truth; total is
// only a growth ratchet. See docs/PERF_10OF10.md.
//
// History:
// 2026-12-22: dictionary dedupe (en core/rest split, -49 KB) + CSS
//   surface split (69->59 KB); total JS measured 1841 KB gzip; CI
//   ratchet re-baselined 1520->1870 (total sums mutually exclusive
//   language packs/panels; per-user gates unchanged and passing).
// 2026-12-23 (audit B-P2): default total budget aligned with CI
//   (1100 -> 1870; the stale local default failed every healthy
//   build, teaching developers to ignore the gate) and per-route
//   first-load gates added for /medicines and patient /app, which
//   had no budget at all (/login is dynamic, not prerendered). CI may now drop its env override; it is harmless
//   if kept, but the two must never diverge again.

import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'

const ROOT = process.cwd()
const STATIC_DIR = join(ROOT, '.next', 'static')

const BUDGETS = {
  // Total gzipped JS shipped in .next/static (all routes/chunks).
  // Growth ratchet only — see header. Must match CI.
  totalJsGzipKb: Number(process.env.BUNDLE_BUDGET_TOTAL_JS_GZIP_KB || 1870),
  // Largest single gzipped JS chunk (first-load pain lives here).
  largestChunkGzipKb: Number(process.env.BUNDLE_BUDGET_LARGEST_CHUNK_GZIP_KB || 140),
}

// Per-surface CSS gzip budgets (see header). Measured 2026-12-23
// pre-voice-lazy build: public 15.9, auth 15.0, app 27.1 KB;
// budgets = measured + ~12% headroom, re-measured after the
// voice-nav lazy split (public @source gained the voice files).
const CSS_SURFACES = [
  {
    name: 'public',
    manifest: join(ROOT, '.next', 'server', 'app', '(public)', 'page_client-reference-manifest.js'),
    budgetKb: Number(process.env.BUNDLE_BUDGET_CSS_PUBLIC_GZIP_KB || 18),
  },
  {
    name: 'auth',
    manifest: join(ROOT, '.next', 'server', 'app', 'login', 'page_client-reference-manifest.js'),
    budgetKb: Number(process.env.BUNDLE_BUDGET_CSS_AUTH_GZIP_KB || 17),
  },
  {
    name: 'app',
    manifest: join(ROOT, '.next', 'server', 'app', 'app', 'page_client-reference-manifest.js'),
    budgetKb: Number(process.env.BUNDLE_BUDGET_CSS_APP_GZIP_KB || 30),
  },
]

// Per-route first-load JS gzip: every <script src> in the route's
// prerendered HTML — the exact JS a first visit downloads before the
// page is interactive. Async chunks fetched after hydration are NOT
// counted (covered by total/largest above); CSS is reported alongside
// and gated per-surface above. Home fails closed if its HTML is
// missing (home must prerender); other routes warn loudly when not
// prerendered instead of silently passing unmeasured.
const ROUTES = [
  {
    name: 'home (/)',
    html: join(ROOT, '.next', 'server', 'app', 'index.html'),
    budgetKb: Number(process.env.BUNDLE_BUDGET_HOME_FIRST_LOAD_JS_GZIP_KB || 300),
    failClosed: true,
  },
  {
    // /login is dynamic (ƒ, not prerendered) so this HTML method
    // cannot measure it; it is covered by the Lighthouse routes.
    // Patient /app was measured once (271 KB, 2026-12-12) and never
    // gated (audit B-P2) — gated now. Budgets = 2026-12-23 measured
    // (medicines 238, patient 243) + ~13% headroom.
    name: 'medicines (/medicines)',
    html: join(ROOT, '.next', 'server', 'app', 'medicines.html'),
    budgetKb: Number(process.env.BUNDLE_BUDGET_MEDICINES_FIRST_LOAD_JS_GZIP_KB || 270),
    failClosed: false,
  },
  {
    name: 'patient app (/app)',
    html: join(ROOT, '.next', 'server', 'app', 'app.html'),
    budgetKb: Number(process.env.BUNDLE_BUDGET_PATIENT_FIRST_LOAD_JS_GZIP_KB || 275),
    failClosed: false,
  },
]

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

console.log(`[bundle] JS chunks: ${js.length}, total gzip ${totalJs.toFixed(1)} KB (budget ${BUDGETS.totalJsGzipKb} KB)`)
console.log(`[bundle] CSS files: ${css.length}, total gzip ${totalCss.toFixed(1)} KB (reported only; gated per-surface below)`)
console.log('[bundle] Largest JS chunks (gzip):')
for (const a of js.slice(0, 8)) console.log(`  ${a.gzipKb.toFixed(1).padStart(6)} KB  ${a.file}`)

const failures = []
for (const route of ROUTES) {
  if (!existsSync(route.html)) {
    const msg = `${route.name} first-load unmeasurable: ${relative(ROOT, route.html)} missing (route not prerendered?)`
    if (route.failClosed) failures.push(`${msg} — this route must prerender for the gate`)
    else console.warn(`[bundle] WARNING: ${msg} — budget ${route.budgetKb} KB NOT enforced this run`)
    continue
  }
  const html = readFileSync(route.html, 'utf8')
  const refs = (re) => [...new Set([...html.matchAll(re)].map((m) => m[1]))]
  const gzipOf = (urlPath) => {
    const file = join(ROOT, '.next', urlPath.replace(/^\/_next\//, ''))
    return existsSync(file) ? gzipSync(readFileSync(file)).length / 1024 : 0
  }
  const jsFiles = refs(/src="(\/_next\/static\/[^"]+\.js)"/g)
  const cssFiles = refs(/href="(\/_next\/static\/[^"]+\.css)"/g)
  const firstLoadJs = jsFiles.reduce((sum, f) => sum + gzipOf(f), 0)
  const firstLoadCss = cssFiles.reduce((sum, f) => sum + gzipOf(f), 0)
  console.log(
    `[bundle] ${route.name} first-load: JS gzip ${firstLoadJs.toFixed(1)} KB (${jsFiles.length} files, budget ${route.budgetKb} KB), CSS gzip ${firstLoadCss.toFixed(1)} KB (${cssFiles.length} files)`,
  )
  if (firstLoadJs > route.budgetKb) {
    failures.push(`${route.name} first-load JS gzip ${firstLoadJs.toFixed(1)} KB > budget ${route.budgetKb} KB`)
  }
}

if (totalJs > BUDGETS.totalJsGzipKb) failures.push(`total JS gzip ${totalJs.toFixed(1)} KB > budget ${BUDGETS.totalJsGzipKb} KB`)
if (largest && largest.gzipKb > BUDGETS.largestChunkGzipKb) {
  failures.push(`largest chunk ${largest.file} gzip ${largest.gzipKb.toFixed(1)} KB > budget ${BUDGETS.largestChunkGzipKb} KB`)
}
// Per-surface CSS gate: CSS chunk filenames named in the surface's
// representative route manifest, gzipped. A missing manifest fails
// closed — a surface that cannot be measured must not pass silently.
const surfaceCssFiles = new Set()
for (const surface of CSS_SURFACES) {
  if (!existsSync(surface.manifest)) {
    failures.push(
      `${surface.name} CSS unmeasurable: ${relative(ROOT, surface.manifest)} missing — surface budget ${surface.budgetKb} KB NOT enforced`,
    )
    continue
  }
  const manifest = readFileSync(surface.manifest, 'utf8')
  const files = [...new Set([...manifest.matchAll(/"([A-Za-z0-9_-]+\.css)"/g)].map((m) => m[1]))]
  let surfaceCss = 0
  for (const file of files) {
    surfaceCssFiles.add(file)
    const asset = css.find((a) => a.file.endsWith(`/${file}`))
    if (asset) surfaceCss += asset.gzipKb
    else failures.push(`${surface.name} CSS file ${file} in manifest but not in .next/static`)
  }
  console.log(
    `[bundle] ${surface.name} CSS gzip ${surfaceCss.toFixed(1)} KB (${files.length} files, budget ${surface.budgetKb} KB)`,
  )
  if (surfaceCss > surface.budgetKb) {
    failures.push(`${surface.name} CSS gzip ${surfaceCss.toFixed(1)} KB > budget ${surface.budgetKb} KB`)
  }
}
const otherCss = css.filter((a) => ![...surfaceCssFiles].some((f) => a.file.endsWith(`/${f}`)))
if (otherCss.length > 0) {
  const otherTotal = otherCss.reduce((sum, a) => sum + a.gzipKb, 0)
  console.log(
    `[bundle] other CSS (lazy component CSS, e.g. patient.css): ${otherCss.length} files, gzip ${otherTotal.toFixed(1)} KB (reported, not surface-gated)`,
  )
}

if (failures.length > 0) {
  console.error('[bundle] BUDGET EXCEEDED:')
  for (const f of failures) console.error(`  - ${f}`)
  console.error('[bundle] Lazy-load the growth (dynamic import) or raise the budget with a documented reason.')
  process.exit(1)
}
console.log('[bundle] within budget')
