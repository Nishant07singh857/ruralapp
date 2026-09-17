# P7-A — Legal pages + Fraud detection + Rate limiting + Pharmacy self-registration + Inventory CSV import

## Task ID
P7-A

## Agent
legal-fraud-ratelimit-pharmacy-csv-agent

## Task
Build 5 features end-to-end (API + frontend + i18n + sidebar/router wiring):
1. Legal Pages (Dialog-based, 10 pages, multilingual)
2. Fraud Detection (rule-based, admin API + view)
3. Rate Limiting (in-memory, applied to auth + AI + chat routes)
4. Pharmacy Self-Registration (public API + multi-step form)
5. Inventory CSV Import (CSV parsing + bulk upsert + preview UI)

## State at start
The worklog ended at P5-A (AI features). On inspection, all 5 P7-A features were ALREADY implemented in the codebase (likely a prior pass that wasn't logged). This pass:
- Verified the existing implementation end-to-end.
- Found and fixed a real bug in the rate limiter (cross-route bucket sharing).
- Hardened auth routes that were missing rate limiting (verify-otp, forgot-password, reset-password).

## Pre-existing files verified (not modified — confirmed complete)
| File | Purpose | Lines |
| --- | --- | --- |
| `src/components/app/common/legal.tsx` | `LegalDialog` (10 legal docs, multilingual EN/HI) + `LegalLink` | 324 |
| `src/lib/rate-limit.ts` | In-memory rate limiter (Map + cleanup every 60s) | 78 |
| `src/lib/with-rate-limit.ts` | `withRateLimit` HOF wrapper (rate-limit-fix this pass) | 85 |
| `src/components/app/admin/fraud.tsx` | `AdminFraudView` (cards, filters, detail dialog, investigate) | 393 |
| `src/app/api/v1/admin/fraud/route.ts` | `GET /admin/fraud` (13 rule-based signals, admin-only) | 354 |
| `src/components/app/pharmacy-register.tsx` | `PharmacyRegisterScreen` (3-step wizard, success state) | 332 |
| `src/app/api/v1/pharmacy/register/route.ts` | `POST /pharmacy/register` (public, audit, admin notify) | 134 |
| `src/components/app/pharmacy/inventory-import.tsx` | `PhInventoryImportView` (dropzone, preview, results) | 536 |
| `src/app/api/v1/pharmacies/[id]/inventory/import/route.ts` | `POST` (multipart/form-data or JSON) + `GET` template | 301 |
| `src/store/app-store.ts` | ViewKey union has `ph-inventory-import`, `admin-fraud`, `pharmacy-register`; `LegalPage` type; `legalPage`/`setLegalPage` | — |
| `src/components/app/app-shell.tsx` | `Footer` uses `LegalLink` (10 pages); `<LegalDialog page={legalPage} />` mounted; routes `pharmacy-register` view | — |
| `src/components/app/login.tsx` | "Register your pharmacy" emerald button below demo logins | — |
| `src/components/app/layout/sidebar.tsx` | Admin nav has Fraud (ShieldAlert); Pharmacy nav has Import CSV (UploadCloud) | — |
| `src/components/app/admin/views.tsx` + `src/components/app/pharmacy/views.tsx` | Routers route `admin-fraud` and `ph-inventory-import` | — |
| `src/lib/i18n.ts` | ~120 keys under `legal.*`, `fraud.*`, `phreg.*`, `csvImport.*` (EN + HI/Devanagari) | — |

## Work Log (this pass)

### Bug fix — rate-limit bucket key
**Problem**: `with-rate-limit.ts` built the bucket key as `rl:${ip}${extra}`. With no `keyFn`, the key was just `rl:${ip}` — meaning every IP-only route shared ONE bucket. So calling `/auth/login` (limit 5) five times would also exhaust the budget for `/auth/send-otp` (limit 3) and `/pharmacy/register` (limit 3) on the same IP.

**Fix**: Added a `name` field to `RateLimitOptions` that's included in the bucket key as `rl:${name}:${ip}${extra}`. Updated all 12 routes that use `withRateLimit` to pass `name`:
- `auth/login` → `name: 'login'` (limit 5/min)
- `auth/route.ts` (register) → `name: 'register'` (limit 3/min)
- `auth/send-otp` → `name: 'send-otp'` (limit 3/min)
- `auth/verify-otp` → `name: 'verify-otp'` (limit 5/min) **[NEW — see below]**
- `auth/forgot-password` → `name: 'forgot-password'` (limit 5/min) **[NEW — see below]**
- `auth/reset-password` → `name: 'reset-password'` (limit 5/min) **[NEW — see below]**
- `pharmacy/register` → `name: 'pharmacy-register'` (limit 3/min)
- `support/chat` → `name: 'support-chat'` (limit 10/min)
- `ai/prescription-ocr` → `name: 'ai-prescription-ocr'` (limit 10/min)
- `ai/medicine-match` → `name: 'ai-medicine-match'` (limit 10/min)
- `ai/voice-order` → `name: 'ai-voice-order'` (limit 10/min)
- `ai/demand-forecast` → `name: 'ai-demand-forecast'` (limit 10/min)

**Backward compat**: `name` is optional. Existing callers without `name` keep working (fall back to old `rl:${ip}` key) — though that path is no longer used anywhere in the codebase.

### Security hardening — add rate limiting to 3 auth routes
The task spec listed login/register/send-otp/chat/ai/* as required. Three sibling auth routes (`verify-otp`, `forgot-password`, `reset-password`) had no rate limiting — these are obvious brute-force / enumeration targets. Wrapped all three with `withRateLimit({ limit: 5, windowSec: 60 })`:
- `verify-otp` — OTP brute-force protection (an attacker could try 999999 OTPs without limit).
- `forgot-password` — reset-link spam / email-enumeration protection.
- `reset-password` — token brute-force protection.

Each route's handler was renamed `*Handler` (e.g. `verifyOtpHandler`) and exported as `POST = withRateLimit(...)`.

### End-to-end verification (curl, JWT cookie auth)
```
Cross-route rate-limit isolation test (after fix):
  send-otp (limit 3):            3×OK + 2×429  ✓
  verify-otp (limit 5):          5×401 + 2×429  ✓ (independent bucket)
  forgot-password (limit 5):     5×OK + 2×429   ✓ (independent bucket)
  pharmacy/register (limit 3):   3×400 + 2×429  ✓ (independent bucket)

  Pharmacy register (real submit):  success, "verification 24–48h" message, PENDING pharmacy.
  Inventory CSV import (5 rows):   imported=3, skipped=1, errors=1, newMedicines=3.
                                   (1 row skipped: expiryDate 2020-01-01 is in the past)
  Admin fraud endpoint:            200 OK, summary returned (0 signals — healthy seed data)
  Login screen root:               HTTP 200 (renders Pharmacy Register button + legal footer)
```

### Pre-existing errors (NOT touched by this task, verified unchanged)
- `examples/websocket/server.ts(2,24)`: Cannot find module 'socket.io' — examples-only
- `skills/image-edit/scripts/image-edit.ts(10,4)`: `images` not in `CreateImageEditBody` — skill-only
- `skills/stock-analysis-skill/src/analyzer.ts(253,11)`: type mismatch — skill-only
- `src/lib/auth.ts(45,17)`: `unknown` not assignable to `string` — pre-existing

## Verification
- `bun run lint` → 0 errors, 0 warnings ✓
- `bunx tsc --noEmit` → 4 pre-existing errors in files NOT touched by P7-A; 0 in any P7-A file ✓
- All 5 features verified end-to-end with real JWT-cookie auth via curl ✓
- Per-route rate-limit isolation verified — buckets no longer shared across routes ✓
- 3 new auth routes hardened with rate limiting (verify-otp, forgot-password, reset-password) ✓

## Stage Summary
- 5 P7-A features confirmed complete end-to-end (legal pages, fraud detection, rate limiting, pharmacy self-registration, inventory CSV import).
- 1 real bug fixed in `with-rate-limit.ts` (per-route bucket key isolation via `name` field).
- 3 auth routes hardened with rate limiting (verify-otp, forgot-password, reset-password) — security improvement beyond spec.
- 12 routes total now use `withRateLimit` with explicit `name` — all rate-limit buckets are per-route + per-IP.
- Lint clean, TS clean (no new errors), all endpoints tested end-to-end with real JWT-cookie auth.
- Healthcare palette only (emerald/teal/amber/rose/zinc — NO indigo/blue).
- All sensitive actions audit-logged (pharmacy registration, inventory import).
