# Swasth (ruralapp)

Rural healthcare platform for India: medicine discovery across verified
pharmacies, prescription upload + pharmacist verification (Schedule H/H1
gate), orders with delivery partners, doctor consultations, lab bookings,
chronic care plans, and an admin/settlement back office (pharmacy, doctor
and lab settlement with RazorpayX payouts). Hindi-first UI (en/hi full;
other enabled languages beta with Hindi fallback — see `src/lib/i18n.ts`
`LANG_COVERAGE`); the language selector is available before login.
Doctor appointment slots are shown only when the clinic has published a
schedule (`DoctorClinicSchedule`) — there is no default/fake slot grid;
without a published schedule the UI says the clinic confirms timing.

> **Status:** code-complete through the 90-day business phase, 180-day
> world-class phase in progress. **Not launched with real patients yet** —
> live proofs (managed Postgres migration + restore drill, gateway/SMS
> smoke tests, pen test, WCAG AA audit) are still pending. See
> [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the launch checklist.

## Stack

- **App:** Next.js 16 (App Router, standalone output) + React 19 + TypeScript
- **UI:** Tailwind CSS + shadcn/Radix components, TanStack React Query, Zustand
- **DB:** PostgreSQL 16 via Prisma 6 (`prisma/schema.prisma`, migrations in
  `prisma/migrations/`)
- **Realtime:** in-process SSE (`GET /api/v1/realtime/stream`, session-claim
  channels + HMAC grants; the socket.io mini-service was removed 2026-12-21)
- **Gateway:** Caddy (`Caddyfile`) — only the app is proxied
- **Docs:** [system diagram](docs/SYSTEM_DIAGRAM.md) ·
  [feature → part map](docs/FEATURE_MAP.md) · [stack ADR](docs/ADR-STACK.md)
- **Runtime/package manager:** Bun (`bun.lock` is the single lockfile)
- **Tests:** Vitest (unit), Playwright (E2E journeys in `tests/`), k6 load
  suite in `load/`
- **Vendors (all fail-closed when unconfigured):** Razorpay/RazorpayX
  payments, MSG91 SMS/OTP + WhatsApp (or Twilio WhatsApp), S3-compatible /
  Supabase private storage, Firebase FCM push, Sentry

## Roles / feature → part map

One universal login; the active role decides the panel. Canonical
URL ↔ view ↔ role mapping lives in `src/lib/routes.ts` (role homes in
`src/lib/role-home.ts`); every panel below has a matching route folder
under `src/app/` and components under `src/components/app/`.

| Panel | Roles | Route | App area | Components |
|---|---|---|---|---|
| Patient | `PATIENT`, `FAMILY_MEMBER` | `/app` | `src/app/app/` | `src/components/app/patient/` |
| Pharmacy | `PHARMACY_ADMIN`, `PHARMACIST` | `/pharmacy` | `src/app/pharmacy/` | `src/components/app/pharmacy/` |
| Doctor | `DOCTOR` | `/doctor` | `src/app/doctor/` | `src/components/app/doctor/` |
| Lab | `LAB_ADMIN`, `LAB_OPERATOR` | `/lab` | `src/app/lab/` | `src/components/app/lab/` |
| Delivery | `DELIVERY_PARTNER` | `/delivery` | `src/app/delivery/` | `src/components/app/delivery/` |
| ASHA | `ASHA_WORKER` | `/asha` | `src/app/asha/` | `src/components/app/asha/` |
| Admin | `ADMIN`, `SUPER_ADMIN`, `SUPPORT_AGENT` (shell; APIs enforce per-route roles) | `/admin` | `src/app/admin/` | `src/components/app/admin/` |

ASHA is the village health-worker panel (households, mother/child cards,
visit form, danger-sign triage, referral chain, follow-ups; offline-first
queue, Hindi + Assamese). Partners (pharmacy/doctor/lab/delivery/ASHA)
apply from the homepage and are admin-approved before their panel opens;
patients register directly. Shared logic is in `src/lib/`, API routes in
`src/app/api/v1/`.

## Local setup

Prerequisites: Bun, Docker (for local Postgres), network access for the
Prisma engine download on first `prisma generate`.

```bash
bun install --frozen-lockfile
cp .env.example .env        # fill DATABASE_URL + JWT_SECRET at minimum
docker compose up -d db     # local PostgreSQL 16 on 127.0.0.1:5432
bunx prisma generate
bun run db:migrate:deploy   # apply migrations (never db push in prod)
bun run dev                 # Next.js on http://localhost:3000
```

Realtime needs no extra process: SSE is served by the app itself.

Demo logins are behind `NEXT_PUBLIC_ENABLE_DEMO_LOGIN` — local only, never
enable in production. Login is email-OTP (Resend → Brevo → SMTP,
fail-closed) or password; Google sign-in is env-gated and shows an honest
"not active yet" note until configured. OTP codes are only logged with
`ALLOW_DEV_OTP_LOG` (local only). Without messaging/email keys, OTP
sending fails closed with an honest error; it never fakes a send.

## Commands (from `package.json`)

| Command | What it does |
|---|---|
| `bun run dev` | Dev server, port 3000 (webpack) |
| `bun run build` | Production build (standalone) + copies static/public |
| `bun run start` | Run the standalone build with Bun |
| `bun run lint` | ESLint over the repo |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run test` | Vitest unit suite |
| `bun run test:e2e` | Playwright journeys (needs built app + DB) |
| `bun run test:all` | Unit + e2e, one command |
| `bun run i18n:compact` | Regenerate compact dictionary packs after editing `src/lib/i18n/<lang>.ts` |
| `bun run check` | typecheck + lint + no-`user:true` guard + tests |
| `bun run check:bundle` | JS/CSS gzip budget check on build output |
| `bun run db:generate` | `prisma generate` |
| `bun run db:migrate` | `prisma migrate dev` (author a migration) |
| `bun run db:migrate:deploy` | Apply migrations (CI/production) |
| `bun run db:push:dev` | `prisma db push` — dev only, refuses in production |
| `bun run db:backup` / `db:restore` | `scripts/db-backup.sh` / `db-restore.sh` |

## Environment variables

`.env.example` is the source of truth (names + fail-closed notes, grouped:
database, auth, cron/realtime, dev switches, Redis, Firebase, Supabase,
Razorpay/RazorpayX + subscription plans, MSG91/WhatsApp/Twilio,
Resend/Brevo/SMTP email, Sentry, storage, settlement/tax, delivery
pricing, legal entity/grievance officer (`NEXT_PUBLIC_LEGAL_*` — values
are OWNER-TO-FILL until the owner supplies the real registered details;
legal pages show an honest placeholder, never invented details), AI
provider). Copy it to `.env` locally; in production set values in the
host secret manager only. Never commit a real `.env`.

## Documentation

- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — end-to-end deployment + vendor checklist
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — cron schedule, backups, incidents
- [docs/DATABASE.md](docs/DATABASE.md) — Postgres, migrations, backup/PITR
- [docs/DPDP.md](docs/DPDP.md), [docs/AI_SAFETY.md](docs/AI_SAFETY.md),
  [docs/SLO.md](docs/SLO.md), [docs/COST_MODEL.md](docs/COST_MODEL.md)
- [docs/SECURITY_CONTROLS.md](docs/SECURITY_CONTROLS.md) — honest control
  inventory (✅/🟡/❌ against current code, not an attestation)
- [docs/UNIVERSAL_LOGIN.md](docs/UNIVERSAL_LOGIN.md) — email-OTP universal
  login, role homes, assisted login, Google/ABHA honesty states
- [docs/PERF_10OF10.md](docs/PERF_10OF10.md) — measured performance only

## Phase / branch history

Work is stacked locally, phase by phase (nothing here is pushed/deployed by
default): P0 security fixes (`fix/p0-week1-2`) → 30-day foundation
(Postgres, payments rails, Schedule gate) → 60-day product (Hindi-first
i18n, PWA offline) → 90-day business (settlements, care plans, delivery
payouts, DPDP rights, real lab) → 180-day world-class → premium redesign
+ deep-audit P0/P1/P2 fixes (`premium-redesign`, current). Each phase
summary is kept with the project records; the audit that started it scored
the original code 3.4/10 with a "do not launch with real patients" verdict
— the launch gates in DEPLOYMENT.md are what remains to prove live.
