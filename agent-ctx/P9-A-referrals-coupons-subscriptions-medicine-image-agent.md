# P9-A — Referrals + Coupons + Subscriptions + Medicine Image Generation

## Agent
Single agent (main) — completed all 4 features in one pass.

## Task
Build 4 growth features for the Swasth rural healthcare platform:
1. Referrals — code, sharing, rewards (₹50 referrer / ₹25 referred)
2. Coupons — proper table-backed discount system (validate, redeem, admin CRUD)
3. Subscriptions — PHARMACY_PRO and DOCTOR_PRO mock plans with monthly/yearly cycles
4. Medicine Image Generation — AI-generated product images via z-ai-web-dev-sdk

## What was created

### API Routes (new)
- `/api/v1/referrals/route.ts` — GET (own code + stats + list), POST (apply a code)
- `/api/v1/referrals/validate/route.ts` — POST (validate code, public-ish)
- `/api/v1/coupons/route.ts` — GET (public active coupons w/ optional pharmacyId)
- `/api/v1/coupons/validate/route.ts` — POST (auth, validate code for cart)
- `/api/v1/coupons/redeem/route.ts` — POST (record redemption, increment usageCount atomically)
- `/api/v1/admin/coupons/route.ts` — GET all / POST create / PATCH update
- `/api/v1/subscriptions/route.ts` — GET (own + plans), POST (subscribe mock)
- `/api/v1/subscriptions/[id]/route.ts` — GET, PATCH (cancel/reactivate)
- `/api/v1/admin/subscriptions/route.ts` — GET all (admin only)
- `/api/v1/medicines/[id]/image/route.ts` — POST (AI image generation, saves to /public/generated/medicines)

### API Routes (modified)
- `/api/v1/orders/create/route.ts` — Replaced hardcoded `SWASTH10` with real Coupon-table validation; supports PERCENTAGE/FLAT/FREE_DELIVERY types, pharmacy scope, NEW_USER category, per-user limits; atomically redeems coupon + audit-logs redemption after order creation
- `/api/v1/orders/[id]/status/route.ts` — On `DELIVERED`, look up the patient's referral row and (if this is their first delivered order) mark REWARDED + notify referrer + audit-log the ₹50 wallet credit

### Frontend components (new)
- `/components/app/patient/referrals.tsx` — `ReferralsView` (code+copy, share link, WhatsApp, stats, list, how-it-works)
- `/components/app/admin/coupons.tsx` — `AdminCouponsView` (table + dialog create/edit, active toggle, redemption stats)
- `/components/app/pharmacy/subscription.tsx` — `PhSubscriptionView` (Free vs Pharmacy Pro comparison, monthly/yearly cycle picker, mock subscribe, cancel)
- `/components/app/doctor/subscription.tsx` — `DocSubscriptionView` (Free vs Doctor Pro, same flow)
- `/components/app/common/medicine-image.tsx` — Shared `MedicineImage` component (renders imageUrl if present, otherwise a colored initial-letter placeholder from the healthcare palette)

### Frontend components (modified)
- `/components/app/layout/sidebar.tsx` — Added nav items: patient "Refer & Earn" (Gift icon), pharmacy/doctor "Subscription" (CreditCard), admin "Coupons" (Sparkles)
- `/components/app/patient/views.tsx` + `/pharmacy/views.tsx` + `/doctor/views.tsx` + `/admin/views.tsx` — Wired new views into the router switch
- `/components/app/patient/cart.tsx` — Replaced hardcoded SWASTH10 check with real `/coupons/validate` call; shows coupon suggestions list (loaded from `/coupons?cartTotal=…`); re-validates when cart changes
- `/components/app/patient/checkout.tsx` — Same refactor: debounced coupon validation, server-authoritative pricing, blocks placement when coupon is invalid
- `/components/app/login.tsx` — Shows a referral banner when URL has `?ref=CODE`
- `/components/app/patient/find-medicine.tsx` — MedicineImage thumbnail next to each result header
- `/components/app/patient/medicine-detail.tsx` — Larger MedicineImage (lg) at the top of the medicine card
- `/components/app/admin/medicines.tsx` — Per-medicine "Generate image" / "Regenerate" button (desktop + mobile), image thumbnail per row

### State + i18n
- `/store/app-store.ts` — Added `ViewKey` entries: `referrals`, `ph-subscription`, `doc-subscription`, `admin-coupons`
- `/lib/i18n.ts` — Added ~90 new keys across English + Hindi for referrals, coupons, subscriptions, medicine-image-generation

### Database
- `/prisma/seed.ts` — Added 6 seeded coupons (SWASTH10, FLAT50, FREEDELIVERY, PHARMA15, REFERRAL25, WELCOME100) + a referral code (SWASTHRAH1) for the patient user
- Backfilled the 6 coupons + SWASTHRAH1 referral code into the live SQLite DB (so the demo works without re-seeding)

### Scripts
- `/scripts/generate-medicine-images.ts` — Batch generator that iterates medicines without imageUrl and calls z-ai-web-dev-sdk directly. Supports `--limit=N` and `--dryRun` flags. Run via `bun run scripts/generate-medicine-images.ts`

## Reward logic
- New user registers via referral → `/referrals` POST creates a new Referral row (status=REGISTERED) + auto-creates a personal `REFERRAL-{suffix}` coupon (₹25 off, per-user limit 1) for the referred user
- Referred user places their first order → order becomes `DELIVERED` → `/orders/[id]/status` POST detects this is the patient's first DELIVERED order, updates the Referral row to REWARDED + sends a notification to the referrer + writes a REFERRAL_REWARDED audit log entry (no wallet table yet — wallet credit is recorded via audit log + notification)

## Lint status
- `bun run lint` → 0 errors, 0 warnings across all new + modified files

## Dev server smoke test
All new API endpoints compile and respond correctly (HTTP 400 for unauthenticated requests — expected):
- referrals.validate → 200 (returns valid: true, referrerName: "Rahul")
- coupons.list / coupons.validate → 400 (auth required)
- admin.coupons.list / admin.coupons.create → 400 (admin required)
- subscriptions.list / subscriptions.create → 400 (auth required)
- admin.subscriptions.list → 400 (admin required)
- medicines.image.generate → 400 (auth required)

## Stage Summary
4 growth features fully wired end-to-end:
1. Referrals: code + share link + apply flow + reward trigger on first DELIVERED order
2. Coupons: real Coupon table with PERCENTAGE/FLAT/FREE_DELIVERY types, pharmacy scope, NEW_USER category, per-user limits, admin CRUD, atomic redemption
3. Subscriptions: PHARMACY_PRO + DOCTOR_PRO with monthly/yearly cycles, mock payment, cancel/reactivate, admin overview
4. Medicine Image Generation: AI generation API + per-medicine admin button + shared MedicineImage component (image w/ colored placeholder fallback) used in find-medicine, medicine-detail, admin-medicines + batch script

All features use the existing architecture patterns (requireRole, withObservability, auditLog, toast, useT, Healthcare palette — NO indigo/blue).
