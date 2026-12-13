# AI KAIN "Beyond the Prompt" — 21 Layers Audit (2026-12-13)

Source: papa-supplied PDF, 26 pages, read completely. Status per layer:
PASS = evidence in code/live, FIXED = gap closed in this change,
EXTERNAL = needs papa/vendor/account action, cannot be coded away.

| # | Layer | Status | Evidence / gap |
|---|-------|--------|----------------|
| 01 | System design | PASS | docs/ARCHITECTURE_AUDIT.md, DATABASE.md; 5 boxes: Patient voice/web → Next.js API → Neon Postgres → B2 storage → Render host. First break: Render free 512MB/sleep. |
| 02 | Architecture | PASS | One Next.js monolith (right size), Prisma, folder structure documented. No microservice sprawl. |
| 03 | Front end | FIXED | error.tsx + not-found existed; loading.tsx + global-error.tsx were missing — added. 360px, voice toggle, English default + language toggle. |
| 04 | Back end logic | PASS | Server re-checks price/role/Schedule-H; paise integers; idempotency on orders/coupons/settlements. |
| 05 | API | PASS | /api/v1 consistent envelope, zod validation, no stack traces/secrets in errors. |
| 06 | Databases | PASS | Neon Postgres, 100 tables live, migrations in prisma/, indexes (search 115ms→1.8ms), backup/restore scripts + drill done. |
| 07 | Storage | EXTERNAL | B2 private bucket swasth-files ready; papa must paste S3_SECRET_ACCESS_KEY in Render. Signed URLs, type/size checks in code. |
| 08 | Auth & permissions | PASS | Universal login, own email OTP, Google, role landing, partner pending→admin verify, server-side role checks, admin MFA. |
| 09 | Security | PASS* | CSP (+upgrade-insecure-requests in prod)/HSTS/X-Frame/COOP, secrets in env, source maps off, API no-store default via src/proxy.ts, timing-safe cron-secret compare on health. *Old .env in git history — JWT/DB secret rotation still EXTERNAL/pending. Pen test external. |
| 10 | Rate limiting | PASS | Login/OTP/AI stricter per-route limits + global per-IP mutation ceiling in src/proxy.ts (webhooks/cron exempt), 429+Retry-After, spoof-resistant client IP (TRUSTED_PROXY_HOPS). |
| 11 | Version control | PASS* | GitHub PR flow, .gitignore blocks .env*. *History contains old .env (see 09) — rotate, history rewrite optional. |
| 12 | Testing | PASS | vitest unit suite + Playwright e2e, one command `bun run check`; perf-sec-pwa.test.ts guards headers/manifest-icons/proxy/font mapping. |
| 13 | CI/CD | EXTERNAL | docs/CI_WORKFLOW.yml ready (least-privilege permissions, concurrency cancel, job timeouts); papa must move to .github/workflows/ci.yml (connector cannot write workflows). Render auto-deploy on merge works. |
| 14 | Cloud hosting | PASS* | Render free + Neon, HTTPS live swasth-b1kz.onrender.com. *Own domain nirvyatech.in + Cloudflare EXTERNAL pending. |
| 15 | CDN | FIXED+EXTERNAL | Immutable cache headers for /_next/static + /fonts + /icons; manifest PNG icons now rendered from SVG (were 404 — binaries never in git); Indic woff2 fetched at build (scripts/fetch-fonts.mjs, were 404) + latin preload for LCP. Cloudflare CDN = EXTERNAL (domain). |
| 16 | Caching | PASS | PWA offline, PHI never cached, static immutable, SW no-cache. |
| 17 | Logging | PASS | src/lib/logger.ts structured, audit hash-chain, OTP/secrets never logged. Render logs retained per plan. |
| 18 | Error tracking | EXTERNAL | Sentry configs + env-gated reporter in code, friendly error pages (global-error added). Needs SENTRY_DSN account. |
| 19 | Monitoring | EXTERNAL | /api/v1/health live (public status-only, detailed checks incl. rate-limit backend behind cron secret, no-store), docs/UPTIME.md + SLO.md ready. Needs external uptime monitor account + alert channel. |
| 20 | Notifications | EXTERNAL | Email OTP chain Resend→Brevo→SMTP in code, fail-closed. Needs Resend/Brevo signup + nirvyatech.in SPF/DKIM/DMARC. |
| 21 | Scaling | PASS | k6 load scripts in load/, SSE realtime, Neon pooled, first limit known: Render free sleep/512MB → paid instance when revenue. |

## Launch checklist verdict
Code-able layers: all PASS/FIXED. Remaining are account/domain/legal
actions only papa can do: B2 secret paste, CI workflow move, domain+
Cloudflare, Resend/Brevo, Sentry DSN, uptime monitor, secret rotation,
pen test, grievance officer/legal, elderly-user testing.
