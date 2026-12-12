# Deployment guide — Swasth (ruralapp)

End-to-end guide for the owner/dev taking this from local code to a live
deployment. **Nothing in this repo auto-deploys.** Every vendor integration
is fail-closed: with keys unset the feature returns an honest error (503 /
"not configured") instead of faking success — so a deployment with missing
keys is visibly broken, never silently fake.

## 1. Architecture in production

```
Internet ──HTTPS──> Caddy (Caddyfile, real domain = auto Let's Encrypt)
                      ├─ /realtime/* ──> realtime mini-service (localhost:3003, JWT auth)
                      └─ everything else ──> Next.js standalone (localhost:3000, Bun)
Realtime relay (localhost:3004) — internal only, NEVER proxied/public.
PostgreSQL 16 (managed, backups + PITR) <── Prisma
Private object storage (S3/R2/MinIO or Supabase): prescriptions, lab-reports, delivery-proof
External: Razorpay/RazorpayX, MSG91 (SMS/OTP/WhatsApp) or Twilio, Firebase FCM, Sentry
Cron caller (host cron / scheduler) ──x-cron-secret──> /api/v1/system/* endpoints
```

## 2. Prerequisites

- A host/VM or container platform that can run Bun + Caddy (or equivalent
  reverse proxy), plus a **managed PostgreSQL 16** with automated backups
  and point-in-time recovery (see `docs/DATABASE.md`).
- A real domain pointed at the host (for TLS; never serve patient traffic
  over plain HTTP — the shipped `Caddyfile` `:81` block is a placeholder,
  replace with your domain).
- Accounts/keys from the vendor checklist in §6.

## 3. Build & run

```bash
bun install --frozen-lockfile
bunx prisma generate            # needs network for the Prisma engine
bun run db:migrate:deploy       # apply prisma/migrations/* to DATABASE_URL
bun run build                   # Next standalone + static/public copied in
bun run start                   # NODE_ENV=production bun .next/standalone/server.js
cd mini-services/realtime-service && bun install && bun run dev   # or a process manager
```

Run the app and realtime service under a process manager (systemd/pm2/etc.)
with restart-on-failure, behind Caddy. Health/readiness: use the app's
health endpoint for deploy gating and roll back to the previous build if
it fails (keep the previous standalone artifact until the new one is
verified).

### Database rules

- Production: `prisma migrate deploy` only. `db:push:dev` refuses to run
  with `NODE_ENV=production` — that is deliberate.
- Migrations present: `0001_baseline`,
  `20261212130000_product60d_broadcast_refill_sla`,
  `20261212140000_business_90d` (plus any added since — check
  `prisma/migrations/`).
- First deploy on a fresh DB: run migrate deploy, then verify with a
  schema diff (`prisma migrate diff`) before taking traffic.
- Backups: `bun run db:backup` (`scripts/db-backup.sh`), restore with
  `bun run db:restore`; `scripts/backup-verify.sh` reports to
  `POST /api/v1/system/backup-verify`. **Do a restore drill on a throwaway
  DB before launch** and record it — an untested backup is not a backup.
- `DATABASE_URL`: managed Postgres URL from the secret manager,
  `sslmode=require`, least-privilege app role, connection limit if pooling.

## 4. Environment variables

Source of truth: `.env.example` (grouped, with fail-closed notes). Set real
values **only** in the host secret manager. Summary of groups:

| Group | Key vars | If unset |
|---|---|---|
| Database | `DATABASE_URL` | App cannot run (required) |
| Auth | `JWT_SECRET` (≥32 chars, same in realtime), `JWT_EXPIRES_IN` | Required in prod; realtime rejects sockets on mismatch |
| Cron/internal | `CRON_SECRET`, `REALTIME_RELAY_SECRET`, `REALTIME_CHANNEL_GRANT_SECRET`, `ALLOWED_ORIGINS` | Cron/relay endpoints fail closed |
| Dev switches | `NEXT_PUBLIC_ENABLE_DEMO_LOGIN`, `ALLOW_DEV_OTP_LOG`, `ALLOW_PROD_SEED`, `SEED_DEMO_PASSWORD`, `ALLOW_SEED_SCALE` | Must stay OFF/unset in production |
| Payments | `RAZORPAY_KEY_ID/SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAYX_*`, `RAZORPAY_PLAN_*` (6 plan ids) | Checkout/subscriptions/payouts return not-configured |
| Messaging | `MSG91_AUTH_KEY`, `MSG91_SENDER_ID`, `MSG91_OTP_TEMPLATE_ID` (+ order/lab templates), `WHATSAPP_PROVIDER`, `MSG91_WHATSAPP_NUMBER` / `TWILIO_*`, `WHATSAPP_TEMPLATE_*` | OTP/SMS/WhatsApp not sent, honest error |
| Email | `SMTP_*` | Reserved names — sender not wired yet; password-reset mail is NOT delivered |
| Storage | `STORAGE_PROVIDER`, `S3_*` (incl. per-bucket overrides) or `SUPABASE_SERVICE_ROLE_KEY`, `STORAGE_SIGNING_SECRET` | Uploads/reports unavailable |
| Push | `NEXT_PUBLIC_FIREBASE_*` (incl. VAPID key) | No FCM push |
| Observability | `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `ALERT_WEBHOOK_URL`, `APP_VERSION`, `GIT_COMMIT_SHA` | No error reporting/alerts |
| Business config | `SETTLEMENT_*_BPS`, `PLATFORM_GSTIN`, `PLATFORM_STATE`, `DELIVERY_*`, `REVIEW_PRIOR_*` | Code defaults/placeholders — CA must confirm tax rates |
| Compliance | `GRIEVANCE_OFFICER_NAME/EMAIL/PHONE`, `AI_PROVIDER_NAME`, `AI_PROVIDER_DPA_CONFIRMED` (only `true` after a signed DPA), `AI_DAILY_*` | Grievance page shows "publishing soon"; AI disabled in prod |
| Site | `NEXT_PUBLIC_SITE_URL`, `NODE_ENV=production`, `REDIS_URL` (optional; in-memory fallback) | SEO/canonical + rate-limit behaviour degraded |

## 5. Cron schedule to configure

All are `POST` endpoints requiring header `x-cron-secret: $CRON_SECRET`
(fail closed when unset). Suggested cadence (confirm against `docs/SLO.md`):

| Endpoint | Cadence | Purpose |
|---|---|---|
| `/api/v1/system/refill-reminders` | hourly | Refill schedule sync + reminders |
| `/api/v1/system/support-escalations` | every 15 min | Support SLA breach sweep |
| `/api/v1/system/subscription-dunning` | daily | Subscription lifecycle/dunning |
| `/api/v1/system/cleanup` | daily | Housekeeping (never deletes audit logs) |
| `/api/v1/system/backup-verify` | daily, after backup | `scripts/backup-verify.sh` posts dump findings |
| `/api/v1/admin/licences/expiring` | daily sweep | Licence-expiry checks |
| Weekly settlement generation | weekly (Mon–Sun IST cycle) | Manual from admin today — no cron endpoint yet |

Also register webhooks: Razorpay → the subscriptions/payments webhook
routes in `src/app/api/` (verify exact paths in code before registering),
WhatsApp provider webhook with `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.

## 6. Vendor setup checklist

- [ ] **Razorpay:** live keys, webhook secret + registration, 6 subscription
      plan ids (`RAZORPAY_PLAN_*`); RazorpayX account + per-pharmacy
      fund-account onboarding (payout approval fails closed until then).
      Penny-test: payment, webhook, refund, payout.
- [ ] **MSG91/DLT:** sender id, OTP + order + lab-report templates approved;
      WhatsApp number + template approvals (OTP, order, medicine-request,
      refill, licence) or Twilio WhatsApp sender. Live SMS/WhatsApp smoke.
- [ ] **Storage:** PRIVATE buckets `prescriptions`, `lab-reports`,
      `delivery-proof` (never public); signed-URL access verified.
- [ ] **Firebase:** project + VAPID key for FCM push.
- [ ] **Sentry + alert webhook:** DSNs set, test event + alert received.
- [ ] **Tax/compliance:** CA confirms commission GST/TDS/TCS treatment and
      `SETTLEMENT_*_BPS` values; `PLATFORM_GSTIN/STATE` set; grievance
      officer named + published; AI provider DPA signed before
      `AI_PROVIDER_DPA_CONFIRMED=true`; privacy/terms pages match reality.
- [ ] **Domain/TLS:** Caddy domain block, HSTS active, demo-login and
      dev-OTP switches confirmed OFF.

## 7. CI

`.github/workflows/ci.yml`: install (frozen lockfile) → `prisma generate`
→ `db:migrate:deploy` (CI Postgres) → typecheck → lint → unit tests →
`check:no-user-true` guard → build → bundle budget; plus an E2E job
(build, Playwright chromium, journeys). CI needs network for the Prisma
engine download — that is the known failure mode in restricted sandboxes.

## 8. Troubleshooting

- **`prisma generate` fails with ECONNRESET / engine download:** the Prisma
  query-engine binary is fetched from the network on first generate. In
  offline/restricted environments this fails and `tsc` then reports a
  cascade of "prisma client not generated" errors (known baseline: 9) and
  `next build` compiles but fails collecting page data with
  `Cannot find module '.prisma/client/default'`. Fix: run generate where
  the engine CDN is reachable (CI/staging), or pre-seed the engine cache.
  This is an environment blocker, not a code error — do not "fix" it by
  editing generated-client imports.
- **Build fails fetching fonts:** Next font loading needs network at build
  time in some setups; build in CI/with network, or self-host the fonts.
- **OTP never arrives:** MSG91 vars unset → fail-closed by design. Check
  `MSG91_AUTH_KEY/SENDER_ID/OTP_TEMPLATE_ID` and DLT template approval.
  `ALLOW_DEV_OTP_LOG` is local-only, never a production workaround.
- **Realtime connects then drops / 401:** `JWT_SECRET` mismatch between app
  and realtime service, or `ALLOWED_ORIGINS` missing the public origin.
- **Payments return 503:** Razorpay vars/plan ids unset — fail-closed.
- **Cron returns 401/503:** missing/wrong `x-cron-secret`, or `CRON_SECRET`
  unset on the server.

## 9. Launch gates (all must be proven live, not just in code)

Pen test clean + admin MFA/session revocation; Postgres migrate + PITR
restore drill; gateway payment/refund/payout penny tests; SMS/WhatsApp
live smoke; k6 staging run with recorded numbers (`load/`); Playwright E2E
green; WCAG AA audit; CA tax sign-off; grievance officer + policies
published. Until then: **do not onboard real patients.**
