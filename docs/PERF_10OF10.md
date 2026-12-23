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

## Bundle — measured 2026-12-23 (premium-redesign, this machine)

Method: complete production build (`bun run build`, Next 16.5.3
Turbopack; on this 6 GB machine the build's TypeScript stage needs
`NODE_OPTIONS=--max-old-space-size=4096` or it OOMs — standalone
`bun run typecheck` passes without it), then
`node scripts/check-bundle.mjs` (gzip per asset; per-route
first-load = `<script src>` set in the prerendered HTML):

| Metric | Measured 2026-12-23 | Budget | Verdict |
| --- | --- | --- | --- |
| Total JS (221 chunks, all routes) | **1832 KB gzip** | 1870 KB | ✅ within |
| Largest JS chunk | **107 KB gzip** | 140 KB | ✅ within |
| Total CSS (4 files) | **61 KB gzip** | 60 KB | ❌ **over by 1 KB** |
| Home `/` first-load JS | **242 KB** (14 files; CSS 16 KB) | 300 KB | ✅ within |
| Medicines `/medicines` first-load JS | **238 KB** (14 files; CSS 16 KB) | 270 KB (new gate) | ✅ within |
| Patient `/app` first-load JS | **243 KB** (15 files; CSS 27 KB) | 275 KB (new gate) | ✅ within |
| Login `/login` first-load JS | dynamic route, not prerendered — HTML method cannot measure it; covered by Lighthouse below | — | ⚠️ unmeasured by bundle gate |

Honest reading:

- **Total JS is a growth ratchet, not a user metric.** It sums
  mutually exclusive chunks (13 language packs, 7 role panels, admin
  recharts, polyfills) that no single user downloads together. The
  per-route first-load gates are the per-user truth.
- **CSS budget is breached** (61/60 KB) by the premium redesign's
  growth. The budget was deliberately NOT raised to fit: either CSS
  comes back under 60 KB or the raise is made explicitly with a
  documented reason (same rule as every ratchet here). Until then
  `bun run check:bundle` correctly exits 1 on a complete build.
- The script's default total budget now matches CI (1870 KB). The
  old 1100 KB local default failed every healthy build, teaching
  developers to ignore the gate (audit B-P2). CI's env override is
  now redundant but harmless; the two must never diverge again.
- `/medicines` and patient `/app` first-load gates are new (audit
  B-P2: they had no budget; `/app` was measured once at 271 KB on
  2026-12-12 and never gated — it is 243 KB now). Budgets are
  measured + ~13% headroom. The script warns loudly (does not
  silently pass) when a route's HTML is missing; home fails closed.

### Stale numbers this doc previously claimed (do not quote)

The pre-2026-12-23 version claimed total JS 1035 KB, CSS 21 KB,
home first-load 193 KB and "only latin+devanagari preloaded
(~44 KB)". All were pre-redesign (2026-12-12 build) and contradicted
CI's 2026-12-22 re-baseline (total 1841 KB, CSS 59 KB, home 239 KB).
The preload claim was also wrong in code: only Inter + Fraunces
Latin were preloaded; Devanagari was not (fixed 2026-12-23, below).

## Fonts / CLS (2026-12-23)

- Latin preloads on every route: Inter variable (48 KB) + Fraunces
  variable (67 KB), only when the files exist on disk.
- Indic preload is now **conditional** (`src/app/layout.tsx`): a
  pre-paint script mirrors the app's language resolution (explicit
  choice in `swasth-store` wins; otherwise Hindi browser language)
  and preloads only the script the user will read — Noto Devanagari
  (120 KB) + Tiro Devanagari (99 KB) for Hindi/Marathi, the matching
  Noto body font for bn/ta/te/kn/ml/gu/pa/or. English users pay
  nothing extra on metered data; Hindi users no longer swap their
  LCP text from a fallback face after hydration.
- Still open (needs `globals-base.css`, design batch): fallback
  metric overrides (`size-adjust` / `ascent-override` /
  `descent-override`) so the remaining swap shifts less, and the
  weight question — CSS declares Indic `font-weight: 400 800` but
  only 400 files are fetched, so Indic bold may be synthetic.
- Delivery proof-photo preview now reserves its box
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
