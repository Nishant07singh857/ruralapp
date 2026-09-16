# Task 2-b — Pharmacy Views (all of them)

**Agent:** pharmacy-views-agent
**Task ID:** 2-b
**Scope:** Build every pharmacy-side view for the Swasth dashboard.

## Files created (10)

1. `src/components/app/pharmacy/views.tsx` — `PharmacyViews` — view router that switches between `ph-dashboard`, `ph-requests`, `ph-request-detail`, `ph-orders`, `ph-order-detail`, `ph-inventory`, `ph-inventory-add`, `ph-customers`, `ph-earnings`. Default → `PhDashboard`.
2. `src/components/app/pharmacy/dashboard.tsx` — `PhDashboard` — 6-stat row (today's orders, open requests, low stock, near expiry, today's sales, total customers). Two-column lists (today's orders top 5 + open requests top 5). Low-stock alert card (amber chips) + near-expiry alert card (rose chips, with day count). All cards clickable to the relevant detail view. Live-updates via `swasth:request-new`, `swasth:request-response`, `swasth:order-status` window events. Pulls `/pharmacies/{id}`, `/orders`, `/medicine-requests` in parallel.
3. `src/components/app/pharmacy/requests.tsx` — `PhRequests` — Tabs (All / Open / Responded). Cards show medicineName, qty, patient, status, radius, createdAt, response count, notes. Click → `ph-request-detail`. "Respond" button on cards where the pharmacy hasn't responded yet. Live-updates via `swasth:request-new` + `swasth:request-response`.
4. `src/components/app/pharmacy/request-detail.tsx` — `PhRequestDetail` — request summary (medicineName, qty, patient, status, radius, notes, prescriptionId flag, createdAt, expiresAt). Respond form (Select status AVAILABLE/PARTIALLY_AVAILABLE/CAN_SOURCE/NOT_AVAILABLE, quantity, price, pickupTime, deliveryTime, notes textarea) → POST `/medicine-requests/{id}/responses`. If already responded: shows the response details in an emerald-bordered card with "You have responded" message. Live-updates via `swasth:request-response`.
5. `src/components/app/pharmacy/orders.tsx` — `PhOrders` — Tabs (All / New / In-progress / Completed). Cards show orderCode, "New" pill for REQUESTED, status badge, patient, items summary, createdAt, fulfilment type, payment pill, total. Quick accept/reject buttons on REQUESTED orders via AlertDialog for reject. Accept uses `markPaid: true` to auto-confirm payment on confirm. Live-updates via `swasth:order-status`.
6. `src/components/app/pharmacy/order-detail.tsx` — `PhOrderDetail` — header card + items table + pricing breakdown + patient info card + payment info + delivery info (with OTP) + prescription verification card (when prescriptionId set: shows Rx info + Verify/Reject buttons calling PATCH `/prescriptions/{id}`) + vertical status timeline (color-coded dots). Status action buttons follow the order state machine (REQUESTED→Accept/Reject, CONFIRMED→Mark preparing, PREPARING→Mark ready / Mark dispatched, READY_FOR_PICKUP→Mark dispatched, OUT_FOR_DELIVERY→Mark delivered). Reject uses AlertDialog. Live-updates via `useRealtimeOrder` hook AND `swasth:order-status` window event.
7. `src/components/app/pharmacy/inventory.tsx` — `PhInventory` — search filter, 4 stats tiles (total SKUs, in-stock, low-stock, near-expiry). Responsive: desktop table / mobile cards. Color-coded rows (green/amber/red/red-expiry). Each row has "Adjust" button → Dialog with `-`/`+` steppers and direct number input that shows the delta live → PATCH `/pharmacies/{id}/inventory` with `{inventoryId, delta}`. "Add inventory" button → `ph-inventory-add`. Live-updates via `swasth:inventory-update`.
8. `src/components/app/pharmacy/inventory-add.tsx` — `PhInventoryAdd` — form: medicine Select populated from `/medicines?limit=200` (with generic name + Rx badge), quantity, MRP (auto-filled from medicine), selling price (defaults to MRP), batch number, expiry date (date input), availability Select (AVAILABLE/LIMITED/OUT_OF_STOCK/CAN_SOURCE — auto-derived from quantity unless user touches the field). Submit → POST `/pharmacies/{id}/inventory`. Amber compliance banner explains batch & expiry importance. Success → toast + navigate to `ph-inventory`.
9. `src/components/app/pharmacy/customers.tsx` — `PhCustomers` — read-only. Aggregates `/orders` by patient name → cards with avatar initials, order count, total spent (excludes cancelled/rejected/failed), last order date. Search filter by name. Summary tiles: total customers, total revenue, total orders, avg order value. No actions.
10. `src/components/app/pharmacy/earnings.tsx` — `PhEarnings` — computes today/week/month/total earnings from `/orders` (excludes cancelled/rejected/failed). Summary cards (4) + stats cards (4: total orders, avg order value, successful payments, pending payments). 7-day earnings BarChart using Recharts (teal-600 fill, NOT indigo/blue). Order-wise earnings list at bottom (cancelled/rejected struck through). Live-updates via `swasth:order-status`.

## Patterns followed (matching Task 2-a patient views)
- `'use client'` at top of every file.
- Named exports exactly as specified — `PharmacyViews`, `PhDashboard`, `PhRequests`, `PhRequestDetail`, `PhOrders`, `PhOrderDetail`, `PhInventory`, `PhInventoryAdd`, `PhCustomers`, `PhEarnings`. No default exports.
- `useT()` for all visible UI strings; `t` passed to shared components (`AvailabilityPill`, etc.).
- All async ops wrapped in try/catch with `toast.error(e.message)`.
- Loading/empty/error states on every data-driven view via shared `LoadingState`/`EmptyState`/`ErrorState` from `@/components/app/common/states`.
- `useAppStore` for `view`, `viewParams`, `setView`, `session` (for `pharmacyId`).
- shadcn/ui components from `@/components/ui/*` (Card, Button, Input, Label, Textarea, Select, Tabs, Dialog, AlertDialog, Table, Avatar, Badge).
- Lucide icons throughout (`Store`, `Megaphone`, `ShoppingBag`, `Package`, `CalendarClock`, `Coins`, `Users`, `RefreshCw`, `ChevronRight`, `AlertTriangle`, `FileText`, `CheckCircle2`, `XCircle`, `Loader2`, `ArrowLeft`, `Truck`, `Bike`, `ShieldCheck`, `Pill`, `PlusCircle`, `Search`, etc.).
- Healthcare palette only — emerald/teal/amber/rose/zinc/sky/purple (used sparingly for `PRESCRIPTION_VERIFICATION` status). NO indigo/blue. Recharts Bar uses `#0d9488` (teal-600).
- Responsive: mobile cards + desktop grids/tables; touch-friendly targets ≥44px; ARIA labels on icon-only buttons (`aria-label="Refresh"`, `aria-label="Increase"`, etc.).
- Realtime: window-event listeners for `swasth:request-new`, `swasth:request-response`, `swasth:order-status`, `swasth:inventory-update`. Plus `useRealtimeOrder` hook for the pharmacy order detail page (with toast on status change).
- Authorization-aware: `isMine` check on order detail to only render status action buttons when `order.pharmacy.id === session.pharmacyId`. Rx verify/reject only shown when Rx is UPLOADED (pending) and the order belongs to this pharmacy.
- Status state machine respected — matches `/api/v1/orders/[id]/status` ALLOWED transitions: REQUESTED→CONFIRMED/REJECTED/CANCELLED, CONFIRMED→PREPARING, PREPARING→READY_FOR_PICKUP or OUT_FOR_DELIVERY, READY_FOR_PICKUP→OUT_FOR_DELIVERY, OUT_FOR_DELIVERY→DELIVERED. PREPARING has two paths depending on fulfilment type (PICKUP can skip straight to READY_FOR_PICKUP; DELIVERY can go directly to OUT_FOR_DELIVERY).

## API endpoints used (verified against existing routes)
- GET `/pharmacies/{pharmacyId}` — pharmacy detail + inventory summary (used by dashboard)
- GET `/pharmacies/{pharmacyId}/inventory` — full inventory list (used by inventory page)
- POST `/pharmacies/{pharmacyId}/inventory` — add/update inventory item (used by inventory-add)
- PATCH `/pharmacies/{pharmacyId}/inventory` — adjust quantity with delta (used by inventory page Adjust dialog)
- GET `/medicines?limit=200` — medicine master catalog (used by inventory-add Select)
- GET `/medicine-requests` — list of patient broadcasts (requests list + dashboard)
- GET `/medicine-requests/{id}` — request detail with responses
- POST `/medicine-requests/{id}/responses` — pharmacy response (request-detail Respond form)
- GET `/orders` — pharmacy orders (orders list, dashboard, customers aggregation, earnings)
- GET `/orders/{id}` — order detail with items, payment, delivery, statusHistory
- POST `/orders/{id}/status` — status transition with `markPaid` flag (orders list quick actions + order-detail buttons)
- GET `/prescriptions/{id}` — prescription detail (order detail Rx verification card)
- PATCH `/prescriptions/{id}` — verify/reject prescription (order detail Verify/Reject buttons)

## Sidebar nav already wired (no changes needed)
The sidebar at `src/components/app/layout/sidebar.tsx` already references `ph-dashboard`, `ph-requests`, `ph-orders`, `ph-inventory`, `ph-inventory-add`, `ph-earnings`. `ph-customers` is intentionally reachable only from the dashboard customer stat tile (it's read-only and doesn't need its own nav slot). `ph-order-detail` and `ph-request-detail` are detail pages reached by clicking a card.

## Verification
- `bun run lint` — **0 errors**, 3 warnings (all in pre-existing files: `prisma/seed.ts`, `chat-widget.tsx`, `realtime-provider.tsx`). NONE in any of my 10 pharmacy files.
- `npx tsc --noEmit` — 0 errors in any `src/components/app/pharmacy/*` file. Remaining TS errors are pre-existing (`examples/websocket`, `skills/*`, `support/chat/route.ts`) plus expected `Module not found` for `doctor/views` and `admin/views` which belong to subsequent agent tasks.

## What's next for other agents
- Doctor views (`@/components/app/doctor/views`) — Task 2-c
- Admin views (`@/components/app/admin/views`) — Task 2-d (or whatever)
These two are still causing `Module not found` errors in `app-shell.tsx`.
