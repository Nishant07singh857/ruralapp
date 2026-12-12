# Performance — measured (10/10 GAPS)

Specialists: Performance Benchmarker + Frontend Developer + SRE.
Budgets: LCP < 2.5s, INP < 200ms, CLS < 0.1 (Slow 4G, mobile),
API p95 < 800ms, bundle budgets in `scripts/check-bundle.mjs`.
CI: `lighthouse` job in `docs/CI_WORKFLOW.yml` + `lighthouserc.json`
(Slow-4G throttling, 3 runs, `/`, `/medicines`, `/login`).

## Bundle: before → after (gzip, `node scripts/check-bundle.mjs`)

| Metric | Before (stale build, 2026-12-12) | After (fresh build) | Budget |
| --- | --- | --- | --- |
| Total JS | 1012 KB / 64 chunks | 1035 KB / 112 chunks | 1100 KB |
| **Largest chunk** | **164 KB ❌ over budget** | **104 KB ✅** | 140 KB |
| CSS | 20 KB | 21 KB | 60 KB |
| Patient `/app` first-load JS | (all 28 patient views in one static graph) | **271 KB** (21 scripts) | — |
| Public `/` first-load JS | — | 193 KB (14 scripts) | — |

Total grew slightly because other partitions added features in parallel;
the *shape* is what changed: many small lazy chunks instead of a few
huge ones, so first load no longer pays for every screen.

### What was done

1. **Dead Firebase SDK removed**: `firebase/firestore` +
   `firebase/storage` were imported in `src/lib/firebase.ts` but used
   nowhere — the main cause of the 164 KB chunk. FCM messaging only now.
2. **Patient views lazy-split**: home stays static; the other 27 views
   (OCR, voice, labs, care-plan, consult…) are `next/dynamic` chunks
   with skeleton loading (`src/components/app/patient/views.tsx`).
3. **Admin views lazy-split**: recharts loads only for
   dashboard/analytics (`src/components/app/admin/views.tsx`).
4. **Consult/assisted UI dynamic-imported** — zero first-load cost.
5. **Images**: the only two `<img>`s are blob/auth-URL previews
   (next/image cannot optimise those); explicit width/height +
   `loading=lazy` + `decoding=async` for zero CLS.
6. **Prefetch discipline**: long public medicine lists use
   `prefetch={false}` (no speculative downloads on metered data).
7. **Long-list rendering**: medicine results render incrementally
   (20 + "Aur dikhayein") instead of hundreds of cards on low-end phones.
8. **Fonts**: self-hosted Indic subsets, `font-display: swap`,
   unicode-range per script; only latin+devanagari preloaded (~44 KB).
   See `docs/DESIGN_SYSTEM.md`.
9. **Skeletons**: lazy views + consult room render skeletons, never
   blank screens.

## Lighthouse (local, measured — not estimated)

Chromium (Playwright build) + Lighthouse 12, mobile form factor,
simulated Slow 4G, against the production build on localhost, `/`:

| Metric | Measured | Budget | Verdict |
| --- | --- | --- | --- |
| Performance score | 0.71 | ≥0.85 (warn) | ⚠️ |
| LCP | **3.07 s** | < 2.5 s | ❌ miss |
| CLS | **0** | < 0.1 | ✅ |
| FCP | 1.40 s | — | — |
| TBT (INP proxy) | 1077 ms | INP < 200 ms | ❌ miss (lab proxy) |
| Total byte weight | 481 KiB | — | — |

Diagnosis from the report: LCP element is the hero paragraph (text);
render-blocking CSS ≈220 ms savings; unused JS ≈55 KiB; bootup 1.5 s
main-thread. Next steps (not done here, honest misses): critical-CSS
inlining for public pages, defer non-critical hydration on the public
shell, and re-measure in CI where the `lighthouse` job now gates
LCP/CLS as errors. Localhost numbers flatter TTFB (20 ms) — real rural
4G will be worse, which is exactly why the budget gate exists.

## API p95 instrumentation

- `src/lib/api-timing.ts`: per-route rolling window (500 samples),
  p50/p95/p99; fed by `withObservability` on every wrapped route.
- `Server-Timing: app;dur=<ms>` response header; structured `SLOW`
  warning log above 800 ms.
- `GET /api/v1/system/timing` (admin): snapshot + over-budget routes
  (p95 > 800 ms with ≥20 samples). In-memory per instance — ship the
  structured logs to an aggregator for fleet-wide SLOs.
- **Index audit note** (DB partition owns indexes): watch first —
  medicine search, medicine-requests list, orders list, appointments
  list, consult chat thread lookup (`SupportTicket.subject`), assisted
  `DomainEvent(aggregateType, aggregateId)`. The last two are new
  query shapes from this partition; add indexes with the dedicated
  models proposed in `docs/CONSULT_ASSISTED.md`.

## Offline / SW audit

- SW (`public/sw.js`): API is network-only except a narrow public
  catalogue allowlist (medicines/pharmacies/labs/coupons GETs);
  PHI/auth/consult/assisted/WebAuthn are never cached; non-GET never
  intercepted; `private/no-store/Set-Cookie` responses never stored.
  Guarded by tests (`tests/unit/ai-eval-offline-perf.test.ts`).
- Outbox sync classification extracted to a pure, tested function
  (`classifySyncError`): 401→login-needed, 4xx→rejected-kept,
  429/5xx/offline→pending-retry. Drafts are never silently dropped.
