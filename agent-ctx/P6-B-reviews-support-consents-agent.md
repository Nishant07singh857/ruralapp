# Task P6-B: Reviews + Support tickets + Consent management

## Summary
Built 3 features end-to-end (API + frontend + seed + router/sidebar wiring + i18n + topbar dropdown):

### Feature 1: Reviews & Ratings
- 3 API routes:
  • `/api/v1/reviews` (GET list with targetType/targetId/page/mine filters + avgRating/ratingCount aggregate; POST create with target existence validation, duplicate prevention, audit log, auto-recompute of pharmacy/doctor/lab denormalized rating).
  • `/api/v1/reviews/[id]` (GET detail; PATCH moderate/hide — admin only; DELETE — owner/admin).
  • `/api/v1/admin/reviews` (GET all reviews for moderation queue, with optional hidden/moderated/targetType filters; user info resolved manually since Review has no relation).
- Frontend:
  • `patient/reviews.tsx` — `ReviewsView` with grid of patient's own reviews, write/edit dialog (targetType picker + dynamic target id dropdown for PHARMACY/DOCTOR/LAB or free input for DELIVERY, 5-star picker, title, comment, max-length validators), delete-with-confirm AlertDialog. Exports shared `StarDisplay` + `StarPicker` used by other views.
  • `patient/pharmacies.tsx` — Dialog refactored to Tabs (Inventory | Reviews). New `PharmacyReviewsTab` shows avg rating, count, list of reviews, and "Write a review" button that opens its own write dialog (POST `/reviews` with targetType=PHARMACY).
  • `patient/doctors.tsx` — Each doctor card now has a clickable rating + "Reviews" button that opens `DoctorReviewsDialog` showing doctor's reviews + write-review flow. Reusable StarDisplay/StarPicker imported from `./reviews`.

### Feature 2: Support Tickets
- 4 API routes:
  • `/api/v1/support/tickets` (GET user's own tickets with last message preview; POST create with category/subject/description/orderId, auto-creates first SupportMessage, notifies ADMIN role via realtime, audit log).
  • `/api/v1/support/tickets/[id]` (GET ticket + all messages; PATCH status — admin/agent only, notifies owner, audit log).
  • `/api/v1/support/tickets/[id]/messages` (GET messages; POST message — owner posts as USER, admin posts as AGENT, auto-reopens RESOLVED/CLOSED on user reply, marks OPEN→IN_PROGRESS on agent reply, realtime emit `ticket:message` on `ticket:${id}` channel, audit log).
  • `/api/v1/admin/support/tickets` (GET all tickets with user + last message included; query filters status/category/search).
- Frontend:
  • `patient/support.tsx` — `SupportView`: grid of patient's tickets (status badge, category, last message preview, freshness), "Create ticket" dialog (8 categories, subject, description, optional orderId), click → `TicketDetailDialog` with messages thread (USER vs AGENT alignment), reply textarea + send button. **Real-time**: subscribes to `ticket:${id}` channel via socket.emit('subscribe'), listens for `ticket:message` events and refreshes on new message.
  • `admin/support.tsx` — `AdminSupportView`: stats tiles (Total / Open / In-Progress / Resolved), filter row (search + status + category selects), desktop Table + mobile cards, click → `TicketDetailDialog` with thread + agent reply + status update buttons (any → IN_PROGRESS/RESOLVED/CLOSED). Same realtime subscription as patient view.

### Feature 3: Consent Management
- 3 API routes:
  • `/api/v1/consents` (GET patient's consents with grantee names resolved manually per grantee type, `liveStatus` computed (ACTIVE/REVOKED/EXPIRED); POST grant with grantee existence + verification status validation, auto-revokes existing active consents for same grantee, default 1-year expiry if not provided, audit log).
  • `/api/v1/consents/[id]` (GET detail; DELETE revoke — owner only, audit log).
  • `/api/v1/consents/granted` (GET consents granted TO this caller — DOCTOR via doctorId, PHARMACY_ADMIN via pharmacyId, ADMIN via granteeId+granteeType query; returns patient IDs + names + scopes; filters expired).
- Frontend:
  • `patient/consents.tsx` — `ConsentsView`: educational card at top ("Your health data, your control"), grid of consent cards with grantee icon (per type), liveStatus badge (Active emerald / Revoked rose / Expired amber), scope badge, granted/expires/revoked dates, "Revoke" button per active consent (AlertDialog confirm). Grant dialog: grantee type (DOCTOR/FAMILY_MEMBER/PHARMACY/LAB), dynamic grantee picker (fetches /doctors, /family-members, /pharmacies, /labs), scope (HEALTH_RECORDS/PRESCRIPTIONS/LAB_REPORTS/ALL), expiry date (optional, defaults to 1 year).
  • `patient/records.tsx` — Consent card now has "Manage consents" button (Lock icon) that routes to `consents` view.
  • `doctor/patients.tsx` — Now fetches `/consents/granted` and shows per-patient consent badge (Has access / No consent), consent scope + expiry shown on consented patient cards. New "With consent" stat tile added.

### Cross-cutting work
- **i18n** (English + Hindi): added ~120 new keys across reviews/support/consent namespaces.
- **ViewKey union** in `app-store.ts`: added `reviews`, `support`, `consents` (patient) and `admin-support`, `admin-reviews` (admin).
- **Sidebar**: patient nav gains Reviews (Star), Consents (ShieldCheck), Support (LifeBuoy); admin nav gains Support (Headphones) before Audit.
- **Topbar**: user dropdown menu gains "Support" item (LifeBuoy icon) that routes to `admin-support` for admin/agent or `support` for everyone else.
- **Routers**: `patient/views.tsx` wired with ReviewsView, SupportView, ConsentsView; `admin/views.tsx` wired with AdminSupportView.
- **Seed**: 7 reviews (4 pharmacy + 3 doctor, ratings 3-5), 3 support tickets with messages (IN_PROGRESS / OPEN / RESOLVED), 4 consents (3 active + 1 revoked demo). Ratings recomputed post-seed via Prisma aggregate. Audit logs seeded for every action.

## Verification
- `bun run lint` → 0 errors, 0 warnings.
- `bunx tsc --noEmit` → only 2 pre-existing errors (both in files NOT touched by this task: `src/app/api/v1/support/chat/route.ts` AI chat route, `src/lib/auth.ts`).
- End-to-end API tests via curl (real JWT-cookie auth):
  • Patient login → GET /reviews?mine=1 returns 7 seeded reviews.
  • Patient login → GET /support/tickets returns 3 seeded tickets.
  • Patient login → GET /consents returns 4 seeded consents (3 active + 1 revoked demo).
  • Admin login → GET /admin/support/tickets returns all tickets.
  • Admin login → GET /admin/reviews returns all reviews with user info.
  • Admin login → PATCH /support/tickets/{id} status=IN_PROGRESS succeeds.
  • Doctor login → GET /consents/granted returns 1 patient (Rahul) who consented to Dr. Mehra with HEALTH_RECORDS scope.
  • Patient POST /reviews (duplicate pharmacy) → correctly rejected with "already reviewed" error.
  • Patient POST /support/tickets (PAYMENT) → ticket created with first message.
  • Patient POST /consents (PHARMACY MediPlus, LAB_REPORTS) → granted; DELETE → revoked; list confirms status.
- Dev server restarted (setsid) to pick up new DB inode after reseed.

## Coding standards
- All new frontend files: `'use client'` at top, named exports exactly as specified, `useT()` for all UI strings, shadcn/ui components from `@/components/ui/*`, try/catch + `toast.error(e.message)` on every async op, LoadingState/EmptyState/ErrorState for every data-driven view, responsive (mobile cards + desktop grids/tables), ARIA labels on icon-only buttons, healthcare palette only (emerald/teal/amber/rose/zinc — NO indigo/blue).
- All API routes: `runtime = 'nodejs'`, async `getSession/requireSession/requireRole` awaited, audit log entries on every sensitive action (REVIEW_CREATED, REVIEW_MODERATED, REVIEW_DELETED, SUPPORT_TICKET_CREATED, SUPPORT_TICKET_STATUS_UPDATED, SUPPORT_MESSAGE_SENT, CONSENT_GRANTED, CONSENT_REVOKED), realtime relays for support messages.
- Realtime: socket.io `ticket:message` event broadcast via internal relay on `ticket:${id}` channel; frontend subscribes via `socket.emit('subscribe', channel)` + `socket.on('ticket:message', handler)` directly on the shared socket (no provider changes needed).

## Notes for downstream agents
- DB was reseeded (db/custom.db reset + db:push + seed) — dev server was restarted to pick up the new file descriptor.
- The `Review` and `Consent` Prisma models have NO relation to User/Pharmacy/Doctor/Lab/FamilyMember defined in the schema — so we resolve grantee/author names manually by querying each entity type after fetching reviews/consents. Don't try to use Prisma `include` on these.
- All four `liveStatus` checks (ACTIVE vs EXPIRED) are computed on the API side, not stored — DB still holds the historical value. Use `liveStatus` from the API response for any UI badges.
- If you want to add more review targets beyond PHARMACY/DOCTOR/DELIVERY/LAB, update both the `TARGET_TYPES` array in `reviews/route.ts` and the `review.type.*` i18n keys.
- If you want to add more support ticket categories, update `CATEGORIES` in both `tickets/route.ts` and `support.tsx` + `support.cat.*` i18n keys.
