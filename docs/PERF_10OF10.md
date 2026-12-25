# Performance — measured state (not 10/10)

> Filename kept for existing links (`scripts/check-bundle.mjs`,
> `src/lib/api-timing.ts`). The old "10/10" title overstated a
> measured miss (audit 2026-12-23, items B-P1/B-P2/B-P8); this doc
> now records only numbers with a date and a method, and labels
> everything else stale or unmeasured.

Budgets: LCP < 2.5s, CLS < 0.1, TBT < 300ms, performance score
≥ 0.85 (Slow 4G, mobile, simulated), API p95 < 800ms, bundle budgets
in `scripts/check-bundle.mjs`. CI: `lighthouse` job +
`lighthouserc.json` (3 runs, `/`, `/medicines`, `/login`).

## Bundle — measured 2026-12-23 (premium-redesign + P2 perf batch, this machine)

Method: complete production build (`bun run build`, Next 16.5.3
Turbopack; on this 6 GB machine the build's TypeScript stage needs
`NODE_OPTIONS=--max-old-space-size=4096` or it OOMs — standalone
`bun run typecheck` passes without it), then
`node scripts/check-bundle.mjs` (gzip per asset, 1-decimal
reporting; per-route first-load = `<script src>` set in the
prerendered HTML; per-surface CSS = CSS named in the surface's
representative route manifest). **Gate exits 0.**

| Metric | Measured 2026-12-23 | Budget | Verdict |
| --- | --- | --- | --- |
| Total JS (220 chunks, all routes) | **1826.5 KB gzip** | 1870 KB | ✅ within |
| Largest JS chunk | **106.6 KB gzip** | 140 KB | ✅ within |
| Home `/` first-load JS | **243.0 KB** (14 files; CSS 16.5 KB) | 300 KB | ✅ within |
| Medicines `/medicines` first-load JS | **239.7 KB** (14 files; CSS 16.5 KB) | 270 KB | ✅ within |
| Patient `/app` first-load JS | **243.8 KB** (15 files; CSS 27.5 KB) | 275 KB | ✅ within |
| Public CSS surface | **16.5 KB gzip** | 18 KB | ✅ within |
| Auth CSS surface (`/login` manifest) | **15.3 KB gzip** | 17 KB | ✅ within |
| App CSS surface | **27.5 KB gzip** | 30 KB | ✅ within |
| Total CSS (4 files, reported only) | **61.5 KB gzip** (incl. 2.2 KB lazy patient.css) | — | ℹ️ not gated, see below |
| Login `/login` first-load JS | dynamic route, not prerendered — HTML method cannot measure it; covered by Lighthouse below | — | ⚠️ unmeasured by bundle gate |

What changed in the P2 perf batch (same-day before/after, same
machine; other batches were landing concurrently, so deltas are
approximate):

- **Voice-nav engine lazy-loaded on mic tap.** The mic button is
  now a static shell (`voice-nav.tsx`); the panel + parser +
  intent/commands/speech engine (`voice-nav-panel.tsx`) loads on
  first tap and auto-starts listening. Home first-load JS
  261.9 → 243.0 KB gzip, medicines 259.4 → 239.7 KB, total JS
  1840.2 → 1826.5 KB. Public CSS rose 16.0 → 16.5 KB because
  `public.css` now actually scans the voice files (their
  utilities were previously unscanned on public routes).
- **CSS gate is per-surface, not total.** Total CSS (61.5 KB)
  sums three mutually exclusive surface stylesheets that each
  embed the shared base; no user downloads them together. The
  old 60 KB total gate failed every build while every surface a
  user loads was 15–28 KB. Surfaces are gated at measured + ~12%
  (public 18 / auth 17 / app 30 KB); total + lazy component CSS
  are still reported. A missing surface manifest fails closed.
- **1-decimal reporting** everywhere in check-bundle (whole-KB
  rounding hid 60.4 vs 61.4 against a 60 budget).

Honest reading:

- **Total JS is a growth ratchet, not a user metric.** It sums
  mutually exclusive chunks (13 language packs, 7 role panels, admin
  recharts, polyfills) that no single user downloads together. The
  per-route first-load gates are the per-user truth.
- The script's default total budget matches CI (1870 KB); CI no
  longer carries a redundant env override, so the two cannot
  diverge. The old 1100 KB local default failed every healthy
  build, teaching developers to ignore the gate (audit B-P2).
- `/medicines` and patient `/app` first-load gates are from audit
  B-P2 (they had no budget; `/app` was measured once at 271 KB on
  2026-12-12 and never gated). The script warns loudly (does not
  silently pass) when a route's HTML is missing; home fails closed.

### Stale numbers this doc previously claimed (do not quote)

The pre-2026-12-23 version claimed total JS 1035 KB, CSS 21 KB,
home first-load 193 KB and "only latin+devanagari preloaded
(~44 KB)". All were pre-redesign (2026-12-12 build) and contradicted
CI's 2026-12-22 re-baseline (total 1841 KB, CSS 59 KB, home 239 KB).
The preload claim was also wrong in code: only Inter + Fraunces
Latin were preloaded; Devanagari was not (fixed 2026-12-23, below).

## Fonts / CLS (2026-12-23, updated P2 perf batch)

- **One pre-paint script is the only preload source**
  (`src/app/layout.tsx`). The old JSX `<link rel="preload">` pair
  was emitted **twice** in prerendered HTML (React hoisting +
  explicit `<head>`); the script dedupes against existing preload
  links and only lists font files that exist on disk.
- Inter Latin (48 KB) preloads always (brand/digits/Latin UI).
  **Fraunces Latin (67 KB) is skipped when Hindi/Marathi is the
  resolved language** — Devanagari display text uses Tiro, so
  Hindi readers no longer download a Latin display serif they
  will not read. Verified by executing the emitted script:
  hi/mr → Inter + Noto Devanagari (120 KB) + Tiro (99 KB);
  en → Inter + Fraunces; bn → Inter + Fraunces + Noto Bengali.
- Indic preload stays conditional on the same language
  resolution as the app (explicit `swasth-store` choice wins;
  otherwise Hindi browser language). English users pay nothing
  extra on metered data; Hindi users no longer swap LCP text
  from a fallback face after hydration. No-JS: no preload, fonts
  still load via CSS `font-display: swap`.
- **Fallback metric overrides are done** (`globals-base.css`):
  `Swasth Sans Fallback` / `Swasth Display Fallback` local faces
  with `ascent-override` / `descent-override` / `line-gap-override`
  computed from the woff2 files, so the remaining swap shifts
  less. Still open: CSS declares Indic `font-weight: 400 800`
  but only 400 files are fetched, so Indic bold may be synthetic.
- Delivery proof-photo preview reserves its box
  (`width`/`height` + `aspect-[4/3]`, audit B-P6).

## Lighthouse — measured 2026-12-23 (post-redesign)

Method: Lighthouse 12.1.0 via `@lhci/cli@0.14 collect`, Playwright
Chromium, production standalone server on localhost, mobile form
factor, simulated Slow 4G (the `lighthouserc.json` throttling),
**1 run per route** (CI runs 3 and medians — treat these as ±noise,
not exact). Localhost flatters TTFB; rural 4G will be worse.

| Route | Perf | LCP | FCP | CLS | TBT | Bytes |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | 0.69 | **3.66s** ❌ | 1.36s | 0 ✅ | **854ms** ❌ | 466 KiB |
| `/medicines` | 0.65 | **3.71s** ❌ | 1.12s | 0 ✅ | **1231ms** ❌ | 491 KiB |
| `/login` | 0.66 | **4.14s** ❌ | 1.02s | 0 ✅ | **930ms** ❌ | 459 KiB |

Budgets: perf ≥0.85, LCP <2.5s, CLS <0.1, TBT <300ms. **Every route
misses perf/LCP/TBT; CLS is clean.** This is worse than the stale
pre-redesign run (perf 0.71, LCP 3.07s, TBT 1077ms on `/`) — the
premium redesign cost real performance and nobody had measured it
until now (audit B-P1).

Gate changes 2026-12-23 (audit B-P8 — "soft where it matters"):
performance score and TBT promoted `warn` → `error` (0.85 / 300ms);
LCP and CLS stay `error`; the lab INP assertion was removed (INP
without a real interaction is not a meaningful lab metric — TBT is
the proxy); FCP (≤1800ms) and total byte weight (≤512000 B) added as
`warn`. On the numbers above the CI lighthouse job is red, and it
should stay red until LCP/TBT actually pass — do not soften
assertions to get green. Known coverage gaps: no signed-in route,
no Hindi-locale run, no field data (CrUX/RUM).

Diagnosis from the earlier report (still the best lead): LCP element
is hero text; render-blocking CSS ≈220ms; unused JS ≈55 KiB; main
thread bootup ≈1.5s. Next steps: critical-CSS inlining for public
pages, defer non-critical hydration on the public shell.

## 2026-12-24 — prefetch + legal-copy trim (measured same day, same machine)

Method: production build before/after, `node scripts/check-bundle.mjs`,
Lighthouse 12.1.0 mobile simulated Slow 4G (lighthouserc throttling),
localhost standalone server. Baseline 1 run/route; after: home 3 runs
(median), medicines 2 runs. Single-run LCP/TBT on this machine varies
±0.4s — treat LCP deltas below that as noise, bytes as deterministic.

Changes: (1) `prefetch={false}` on the 9 public links that still
prefetched (logo, CtaRow primary, home /help + /medicines CTA,
accessibility links, legal-route links) — baseline home fetched
4 RSC prefetches (24.8 KiB) and medicines 6 (31.1 KiB, incl. app CSS)
during load; after: 0. (2) legal/privacy English copy (244 keys,
~24 KB raw) moved out of the static en-core seed into the lazy
legal-dialog chunk (`legal-en.ts`, seeded via `seedEnglishDict`), so
home/medicines/login first load no longer downloads legal text; the
dialog still renders synchronously (verified /legal/privacy at
390px, no raw keys). Total-JS ratchet rose 1834.1 -> 1840.4 KB
(legal values now also sit in en-rest for full-English completeness)
— per-user first load is the metric that fell.

| Metric | Before | After |
| --- | --- | --- |
| Home first-load JS gzip | 243.3 KB | **235.2 KB** |
| Medicines first-load JS gzip | 239.9 KB | **231.8 KB** |
| Patient /app first-load JS gzip | 244.0 KB | **235.9 KB** |
| Home total transfer (LH) | 468 KiB | **436 KiB** |
| Medicines total transfer (LH) | 495 KiB | **394 KiB** |
| Home LCP | 3.66s (1 run) | 3.65s median (3.55-3.65) — unchanged within noise |
| Medicines LCP | 3.76s (1 run) | 2.88s / 3.67s (2 runs) — variance too high to claim |
| CLS | 0 | 0 |

Honest reading: LCP is still ~3.6s vs the 2.5s budget. The remaining
cost is structural: 235 KB gzip first-load JS hydration (React +
router + en-core public/auth dictionary), 116 KB of preloaded
Inter+Fraunces, render-blocking CSS, and main-thread style/layout on
4x-throttled CPU (LCP element = hero H1 text, 87% render delay).
Next levers, in order: shrink en-core further (pub.* is mostly
server-rendered for English; chrome needs only a subset), critical
CSS for public pages, defer non-critical hydration. Do not soften
the Lighthouse gate.

## What keeps first load small (verified in code, audit B)

Lazy-split role panels and admin recharts; Firebase messaging
dynamically imported, never in first load; `optimizePackageImports`
for lucide/recharts; immutable cache headers for `/_next/static`
and `/fonts`; compression on, no prod sourcemaps; skeletons instead
of blank screens; `prefetch={false}` discipline on long public
lists; incremental medicine-list rendering; service-worker cache
allowlist excluding PHI. Public assets are small: `public/` ≈1.2 MB
of which fonts are 1.1 MB (12 woff2, per-script unicode-range).

## API p95 instrumentation

- `src/lib/api-timing.ts`: per-route rolling window (500 samples),
  p50/p95/p99; fed by `withObservability` on every wrapped route.
- `Server-Timing: app;dur=<ms>` response header; structured `SLOW`
  warning log above 800 ms.
- `GET /api/v1/system/timing` (admin): snapshot + over-budget routes
  (p95 > 800 ms with ≥20 samples). In-memory per instance — ship the
  structured logs to an aggregator for fleet-wide SLOs.

## Offline / SW audit

- SW (`public/sw.js`): API is network-only except a narrow public
  catalogue allowlist (medicines/pharmacies/labs/coupons GETs);
  PHI/auth/consult/assisted/WebAuthn are never cached; non-GET never
  intercepted; `private/no-store/Set-Cookie` responses never stored.
  Guarded by tests (`tests/unit/ai-eval-offline-perf.test.ts`).
- Outbox sync classification extracted to a pure, tested function
  (`classifySyncError`): 401→login-needed, 4xx→rejected-kept,
  429/5xx/offline→pending-retry. Drafts are never silently dropped.
