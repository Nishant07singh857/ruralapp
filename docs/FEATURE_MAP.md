# Swasth — Feature → Part Map

AI KAIN audit item 3. Where each feature lives: page routes
(`src/app`), UI components (`src/components/app`), API
(`src/app/api/v1`), domain logic (`src/lib`). Counts measured
2026-12-21: 210 API route files, 106 Prisma models, 7 role panels.

## Panels

| Panel | Pages | Components | API | Domain lib |
|---|---|---|---|---|
| Public (SEO) | `src/app/(public)` (9) | `home-sections`, `catalogue-sections` | `medicines`, `pharmacies`, `doctors`, `labs` | `generic-substitutes`, `licence` (public select) |
| Patient | `src/app/app` (32) | `components/app/patient` | `orders`, `prescriptions`, `appointments`, `care-plans`, `refills`, `family-members`, `insurance`, `subscriptions`, `reviews`, `support`, `medicine-requests`, `assisted-requests`, `referrals`, `coupons` | `stock`, `checkout-plan`, `schedule-gate`, `money`, `wallet`, `refill`, `care-plan`, `insurance`, `plans` |
| Pharmacy | `src/app/pharmacy` (13) | `components/app/pharmacy` | `pharmacies`, `pharmacy` (create-bill), `orders` | `inventory-import`, `settlement`, `pharmacy-cache`, `licence` |
| Doctor | `src/app/doctor` (8) | `components/app/doctor` | `doctor`, `appointments`, `prescriptions` | `consult`, `prescription-access` |
| Lab | `src/app/lab` (3) | `components/app/lab` | `lab`, `lab-orders`, `labs` | `lab`, `lab-server`, `lab-qa` |
| Delivery | `src/app/delivery` (3) | `components/app/delivery` | `delivery`, `orders` | `delivery-state`, `delivery-assignment`, `delivery-ops`, `delivery-payout`, `cold-chain` |
| ASHA | `src/app/asha` (10) | `components/app/asha` | `asha` | `asha` (danger-sign rules), offline queue in `lib/offline` |
| Admin | `src/app/admin` (14) | `components/app/admin` | `admin`, `experiments`, `ai-ops` | `audit`/`audit-chain`, `analytics`, `broadcast`, `unit-economics`, `admin-mfa-gate` |
| Auth | `login`, `register`, `partner-apply`, `pharmacy-register`, `forgot/reset-password` | `components/app/auth`, `login.tsx`, `patient-register.tsx` | `auth`, `profile`, `devices`, `privacy`, `consents` | `auth`, `session`, `universal-login`, `registration-verify`, `mfa-totp`, `webauthn`, `data-rights` |

## Cross-cutting

| Feature | Where |
|---|---|
| i18n (13 languages, lazy compact packs) | `src/lib/i18n.ts`, `src/lib/i18n/*` (+ generated `compact/*`), `components/app/common/use-t` |
| Voice operation | `src/lib/voice/*`, `components/app/common/voice-operator.tsx`, patient voice hero |
| Realtime updates | `src/lib/realtime.ts` + `realtime-bus.ts` (SSE), `components/app/realtime-provider.tsx` |
| Notifications | `src/lib/notifications/*`, `lib/email/*`, `lib/messaging/*`, `components/app/notifications` (FCM) |
| Payments | `src/lib/payments/*`, API `payments` |
| AI features | API `ai`, `ai-ops`; `lib/ai-guard.ts`, `ai-safety.ts`, `ai-ops/*` |
| ABHA/ABDM | API `abha`; `lib/abdm.ts`, `abdm-callback.ts` |
| Offline/PWA | `src/lib/offline/*`, `public/sw.js`, `components/app/common/offline-banner.tsx` |
| Cache | `src/lib/redis.ts`, `pharmacy-cache.ts`, React Query in `lib/query/*` |
| Security gates | `lib/rate-limit.ts`, `with-rate-limit.ts`, `api.ts` (session/role), `upload-validation.ts`, CSP/headers in `next.config.ts` |
| Cron/system jobs | API `system/*` (external caller, `x-cron-secret`) |
| Chat/support widget | `components/app/chat`, API `support` |

## Reading order for a new dev

`README.md` → `docs/SYSTEM_DIAGRAM.md` → this map → `src/lib/routes.ts`
(role routing) → the panel's `views.tsx` → its API routes → domain lib.
