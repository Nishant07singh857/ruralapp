# ADR — Stack choices and why each dependency earns its place

AI KAIN audit item 4. Short form: what we chose, why, and what would
make us revisit. Dependencies: 42 runtime + 13 dev after the
2026-12-21 dead-dependency removal (18 zero-import packages deleted:
react-hook-form + resolvers, input-otp, next-themes, vaul,
socket.io + socket.io-client, and 11 unused Radix primitives —
forms are hand-rolled, theme is a 30-line provider, realtime is SSE).

## Core

| Choice | Why | Revisit when |
|---|---|---|
| Next.js 16 App Router, standalone | One process serves SEO pages + PWA panels + 210 API routes; Render free tier = one service | Panel count/team outgrows a monolith |
| React 19 + TypeScript strict | Type safety across 106-model domain; build fails on type errors | — |
| Bun runtime + package manager | Fast install/run on 512 MB; `bun.lock` single lockfile | Bun-specific bugs in prod |
| PostgreSQL + Prisma 6 | Relational integrity for money/stock/audit; migrations + typed client; Neon WS driver because Render blocks TCP 5432 | India-region Postgres before real borrower/patient data at scale (data residency) |
| Tailwind CSS 4 + Radix + shadcn-style `components/ui` | Accessible primitives, design tokens (`sw-*`), no CSS-in-JS runtime cost | — |
| TanStack React Query | Server-state cache/invalidation per panel; PHI keys user-scoped | — |
| Zustand | Small client store (lang, cart, session UI) without boilerplate | — |
| Zod 4 | One validation schema language for API bodies/params | — |

## Feature dependencies (each has ≥1 real import; grep-verified)

| Package | Used for |
|---|---|
| `lucide-react` | Icons (tree-shaken via `optimizePackageImports`) |
| `recharts` | Admin charts only, `next/dynamic` lazy (~106 KB gzip chunk, never in patient first-load) |
| `sonner` | Toasts |
| `firebase` | FCM web push only, dynamic-imported (firestore/storage deliberately absent) |
| `jose` | JWT session/grant signing |
| `bcryptjs` | Password hashing (pure JS, no native build on Render) |
| `ioredis` | Optional Redis cache + rate limits; app runs without it (fail-open cache) |
| `ws` + `@neondatabase/serverless` + `@prisma/adapter-neon` | Neon Postgres over WebSocket/443 |
| `@supabase/supabase-js` | Supabase private-storage backend option (dynamic import in `lib/storage.ts`) |
| `nodemailer` | SMTP leg of the email fallback chain |
| `sharp` | Upload image validation/re-encode, PWA icons |
| `z-ai-web-dev-sdk` | AI provider (OCR, matching, forecast) behind `ai-guard` |
| `class-variance-authority`, `clsx`, `tailwind-merge`, `tailwindcss-animate`, `tw-animate-css` | shadcn/ui variant + class plumbing |
| Radix primitives (16 kept) | dialog, dropdown, select, tabs, switch, slider, etc. — only ones with a `components/ui` wrapper in use |

## Dev

Vitest (unit, DB-free), Playwright (e2e journeys), ESLint +
eslint-config-next, TypeScript, Tailwind/PostCSS, `@types/*` for
ws/nodemailer/react. `bun run test:all` = unit + e2e in one command.

## Deliberately NOT used

- **socket.io** — removed; in-process SSE fits one-process hosting.
- **react-hook-form / input-otp / vaul / next-themes** — removed
  unused; hand-rolled equivalents already shipped.
- **Redis as a requirement** — optional by design; single-instance
  correctness must not depend on it.
- **A job queue** — cron endpoints + external caller until volume
  proves the need.
