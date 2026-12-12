# Swasth (ruralapp)

Rural healthcare platform for India: medicine discovery across verified
pharmacies, prescription upload + pharmacist verification (Schedule H/H1
gate), orders with delivery partners, doctor consultations, lab bookings,
chronic care plans, and an admin/settlement back office. Hindi-first UI
(en/hi full; mr/bn/ta beta with Hindi fallback — see `src/lib/i18n.ts`
`LANG_COVERAGE`).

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
- **Realtime:** socket.io mini-service in `mini-services/realtime-service`
  (JWT-authenticated; internal relay port never exposed publicly)
- **Gateway:** Caddy (`Caddyfile`) — only `/realtime/*` and the app are proxied
- **Runtime/package manager:** Bun (`bun.lock` is the single lockfile)
- **Tests:** Vitest (unit), Playwright (E2E journeys in `tests/`), k6 load
  suite in `load/`
- **Vendors (all fail-closed when unconfigured):** Razorpay/RazorpayX
  payments, MSG91 SMS/OTP + WhatsApp (or Twilio WhatsApp), S3-compatible /
  Supabase private storage, Firebase FCM push, Sentry

## Roles

`patient`, `pharmacy`, `doctor`, `lab`, `delivery`, `admin` — each with its
own app area under `src/app/` and components under `src/components/app/`.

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

Realtime (optional locally, needed for live order updates):

```bash
cd mini-services/realtime-service && bun install && bun run dev
```

It must share `JWT_SECRET` and `REALTIME_RELAY_SECRET` with the app.

Demo logins are behind `NEXT_PUBLIC_ENABLE_DEMO_LOGIN` — local only, never
enable in production. OTP codes are only logged with `ALLOW_DEV_OTP_LOG`
(local only). Without MSG91 keys, OTP sending fails closed with an honest
error; it never fakes a send.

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
Razorpay/RazorpayX + subscription plans, MSG91/WhatsApp/Twilio, SMTP
(reserved — sender not wired yet), Sentry, storage, settlement/tax,
delivery pricing, grievance officer, AI provider). Copy it to `.env`
locally; in production set values in the host secret manager only. Never
commit a real `.env`.

## Documentation

- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — end-to-end deployment + vendor checklist
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — cron schedule, backups, incidents
- [docs/DATABASE.md](docs/DATABASE.md) — Postgres, migrations, backup/PITR
- [docs/DPDP.md](docs/DPDP.md), [docs/AI_SAFETY.md](docs/AI_SAFETY.md),
  [docs/SLO.md](docs/SLO.md), [docs/COST_MODEL.md](docs/COST_MODEL.md)

## Phase / branch history

Work is stacked locally, phase by phase (nothing here is pushed/deployed by
default): P0 security fixes (`fix/p0-week1-2`) → 30-day foundation
(Postgres, payments rails, Schedule gate) → 60-day product (77 routes,
Hindi-first i18n, PWA offline) → 90-day business (settlements, care plans,
delivery payouts, DPDP rights, real lab) → 180-day world-class
(`feat/worldclass-180d`, current). Each phase summary is kept with the
project records; the audit that started it scored the original code
3.4/10 with a "do not launch with real patients" verdict — the launch
gates in DEPLOYMENT.md are what remains to prove live.
