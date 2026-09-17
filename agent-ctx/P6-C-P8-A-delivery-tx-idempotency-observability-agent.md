# P6-C + P8-A — Delivery Partner UI + Transactions/Idempotency/Concurrency + Observability

Task ID: P6-C + P8-A
Agent: delivery-tx-idempotency-observability-agent
Task: Build the Delivery Partner UI end-to-end (4 API routes + 3 frontend views + sidebar/router/app-shell wiring + seed + login demo account), add database transactions + idempotency keys to all create endpoints (orders, lab-orders, appointments, medicine-requests), and add a minimal observability layer (structured logger + per-request ID + `withObservability` HOF + `/api/v1/health` endpoint).

## Architecture context (verified, not modified)

- Next.js 16 App Router + TypeScript + Tailwind 4 + shadcn/ui
- Prisma + SQLite (`@/lib/db`)
- API base: `/api/v1`
- Async JWT-cookie auth (`await getSession(req)` / `await requireRole(req, [...])`) — never sync
- i18n via `useT()` from `@/components/app/common/use-t`
- Toast via `import { toast } from 'sonner'`
- Realtime via socket.io (port 3003) + internal relay (port 3004) — best-effort, never blocks the response
- Healthcare palette: emerald/teal/amber/rose/zinc — NO indigo/blue

## Files created (15 new)

### Observability layer (4 new lib/endpoint files)
- `src/lib/logger.ts` — minimal pino-style structured JSON logger. `log.info({ msg, ...meta })`, `log.warn(...)`, `log.error({ msg, err, ...meta })`. Every line is a single JSON object with `time`, `level`, `msg`, `requestId`, `userId`, `role`, `route`, `method`, `path`, `status`, `latencyMs`, and a normalized `err` (name/message/stack) when applicable. Never throws, always returns void. Server-only.
- `src/lib/request-id.ts` — `newRequestId()` (crypto.randomUUID with manual fallback), `getOrNewRequestId(req)` (echoes inbound `x-request-id` if valid, else mints new), `withRequestId(res, requestId)` (attaches header to a NextResponse), `REQUEST_ID_HEADER = 'x-request-id'`.
- `src/lib/with-observability.ts` — HOF `withObservability({ name, readSession }, handler)`. Generates request ID, starts latency timer, best-effort reads session for `userId`/`role` logging (no failure if session can't be read), calls handler, attaches `x-request-id` to the response, logs `{ msg, requestId, route, method, path, status, latencyMs, userId, role }`. On uncaught error returns 500 with the request_id in the body so users can quote it to support. Composable with `withRateLimit` (rate-limit runs INSIDE observability so a 429 still gets a request_id and a log line).
- `src/app/api/v1/health/route.ts` — `GET /api/v1/health` (no auth). Returns `{ status: 'ok'|'degraded', timestamp, db: 'connected'|'error', version: '1.0.0' }`. Probes DB with `db.$queryRaw\`SELECT 1\``. HTTP 200 when DB healthy, 503 when degraded.

### Delivery API (4 new routes)
- `src/app/api/v1/delivery/orders/route.ts` — `GET` (DELIVERY_PARTNER + ADMIN). Lists orders with `status in [READY_FOR_PICKUP, OUT_FOR_DELIVERY]`, `fulfilmentType=DELIVERY`, with a non-null `delivery` row. Includes items, patient (with user for the patient name + phone), pharmacy (pickup), payment, delivery, statusHistory. Wrapped in `withObservability('delivery.orders.list')`.
- `src/app/api/v1/delivery/orders/[id]/route.ts` — `GET` (DELIVERY_PARTNER + ADMIN). Full order detail for a delivery partner. Rejects non-DELIVERY orders with `400 'Order is not a delivery order'`. Wrapped in `withObservability('delivery.orders.get')`.
- `src/app/api/v1/delivery/orders/[id]/status/route.ts` — `POST` (DELIVERY_PARTNER + ADMIN). Updates `Delivery.status` along the flow `ASSIGNED → ACCEPTED → AT_PHARMACY → PICKED_UP → IN_TRANSIT → ARRIVED → DELIVERED`. The DELIVERED transition REQUIRES an OTP that matches `Delivery.otp` — missing/incorrect OTP → `400 'OTP_REQUIRED' | 'INVALID_OTP'`. Order + Delivery updates are wrapped in `db.$transaction()`. PICKED_UP sets `Order.status=OUT_FOR_DELIVERY`; DELIVERED sets `Order.status=DELIVERED` + adds an `OrderStatusHistory` row with note `Delivery: DELIVERED`. Sends patient notifications (`DELIVERY_PICKED_UP`, `DELIVERY_IN_TRANSIT`, `DELIVERY_ARRIVED`, `DELIVERED`) + realtime relays on `channels.order(id)` (event `delivery:update`) and `channels.user(patientUserId)` (event `notification`). Audit logs `DELIVERY_<STATUS>` with `{ from, to, orderStatusSetTo, otpVerified }`. Wrapped in `withObservability('delivery.orders.updateStatus')`.
- `src/app/api/v1/delivery/orders/[id]/location/route.ts` — `POST` (DELIVERY_PARTNER + ADMIN). Body `{ lat, lng }`. Validates lat/lng ranges. Persists a `DELIVERY_LOCATION_PING` audit-log row with `{ orderCode, lat, lng }` — a tamper-evident trail for the MVP (a future schema can add a proper `DeliveryLocation` model with a spatial index). Returns `{ ok, lat, lng, orderId }`. Wrapped in `withObservability('delivery.orders.updateLocation')`.

### Delivery frontend (3 new components)
- `src/components/app/delivery/views.tsx` — `DeliveryViews` router. Routes `del-dashboard` → `DeliveryDashboard`, `del-order-detail` → `DeliveryOrderDetail`.
- `src/components/app/delivery/dashboard.tsx` — `DeliveryDashboard`. Four stat tiles (Assigned, In transit, Delivered today, Earnings mock), active-deliveries list with status badge + patient name + pharmacy + address + ETA + next-action button (Accept/At pharmacy/Picked up/In transit/Arrived/Delivered). The DELIVERED next-step routes to the detail screen with a toast `Enter the customer's OTP to mark as delivered`. Each row has a tel: link to call the patient (when phone exists). 30-second polling refresh + best-effort `swasth:order-status` / `swasth:delivery-update` window-event refresh. Loading / empty / error states via shared `LoadingState`, `EmptyState`, `ErrorState`. ARIA labels on all icon-only buttons. Healthcare palette (emerald/teal/amber). i18n via `useT()` for every visible string.
- `src/components/app/delivery/order-detail.tsx` — `DeliveryOrderDetail`. Pickup (pharmacy) and Drop (patient) cards with full addresses + pincodes. Map placeholder card (decorative grid + pharmacy→patient pin pins + dashed route line + a Truck icon mid-route) with a clear disclaimer that live map rendering is a placeholder and the user should use the pincodes in their preferred navigation app. Items table. Payment card with method (COD/UPI), status, amount-to-collect, COD cash-collection note, the delivery OTP shown in a ShieldCheck banner (with hint to ask the customer to read it aloud), and ETA. Visual stepper (ACCEPTED → AT_PHARMACY → PICKED_UP → IN_TRANSIT → ARRIVED → DELIVERED) with done/current/future dot colors. Status actions card with the next-step button (or, when at ARRIVED → DELIVERED, an OTP input + Verify & Deliver button). Wrong OTP → toast.error; correct OTP → toast.success + redirect back to dashboard on next visit. tel: link to call patient. Loading / empty / error / not-found states. All strings via useT(). Healthcare palette only. Back button to dashboard.

## Files modified (12 existing)

### Prisma schema (1)
- `prisma/schema.prisma` — Added `idempotencyKey String? @unique` to four models: `Order`, `LabOrder`, `Appointment`, `MedicineRequest`. All optional + unique — backward compatible (existing rows have NULL). Re-ran `bun run db:push --accept-data-loss` after editing.

### Transactions + idempotency (4 API routes)
- `src/app/api/v1/orders/create/route.ts` — Refactored:
  1. **Idempotency**: accepts `idempotencyKey` in body. If provided AND a matching Order exists → returns that order with `idempotentReplay: true` and skips side-effects. If not provided → mints a UUID and returns it in the response so clients can replay safely.
  2. **Transaction**: the `Order` create (with nested `items`, `statusHistory`, `payment`, `delivery`) is now wrapped in `db.$transaction(async (tx) => tx.order.create({...}))`. Any sub-operation failure rolls back the whole order — no orphan payments or deliveries. Post-commit side-effects (notification, realtime relays, audit log) stay OUTSIDE the transaction so a transient realtime outage cannot roll back a committed order.
  3. **Observability**: `export const POST = withObservability({ name: 'orders.create' }, createOrderHandler)`.
  4. The handler is now a named `createOrderHandler` function (was anonymous `POST`).
- `src/app/api/v1/lab-orders/route.ts` — Refactored the `POST` into a named `bookLabHandler` + idempotency on `idempotencyKey` + `export const POST = withObservability({ name: 'lab-orders.create' }, bookLabHandler)`. GET handler untouched.
- `src/app/api/v1/appointments/route.ts` — Refactored the `POST` into `bookAppointmentHandler` + idempotency on `idempotencyKey` + `export const POST = withObservability({ name: 'appointments.create' }, bookAppointmentHandler)`. GET handler untouched.
- `src/app/api/v1/medicine-requests/route.ts` — Refactored the `POST` into `createMedRequestHandler` + idempotency on `idempotencyKey` (prevents duplicate broadcast to pharmacies) + `export const POST = withObservability({ name: 'medicine-requests.create' }, createMedRequestHandler)`. GET handler untouched.

### Payments as part of order status (1 API route)
- `src/app/api/v1/orders/[id]/status/route.ts` — The implicit "payments" endpoint (the spec called for applying observability to "payments"; this codebase has no separate payments route — payments flip to `SUCCESS` when a pharmacy sets `markPaid=true` alongside `CONFIRMED`, and to `REFUNDED` on CANCEL/FAILED). Refactored:
  1. **Transaction**: the order status update + OrderStatusHistory insert + (conditional) payment status update + delivery status update are now wrapped in a single `db.$transaction()` so a failure in the linked payment update cannot leave the order in an inconsistent state.
  2. **Observability**: `export const POST = withObservability({ name: 'orders.updateStatus' }, updateStatusHandler)`.
  3. The handler is now a named `updateStatusHandler` function. No change to the state-machine semantics (`ALLOWED` map untouched).

### Observability applied to existing routes (5 API routes)
- `src/app/api/v1/auth/login/route.ts` — `export const POST = withObservability({ name: 'auth.login', readSession: false }, withRateLimit({...}, loginHandler))`. Note `readSession: false` because login is the very route that mints the session.
- `src/app/api/v1/support/chat/route.ts` — `export const POST = withObservability({ name: 'support.chat' }, withRateLimit({...}, chatHandler))`.
- `src/app/api/v1/ai/prescription-ocr/route.ts` — wrapped `withObservability({ name: 'ai.prescription-ocr' }, withRateLimit(...))`.
- `src/app/api/v1/ai/medicine-match/route.ts` — wrapped `withObservability({ name: 'ai.medicine-match' }, withRateLimit(...))`.
- `src/app/api/v1/ai/voice-order/route.ts` — wrapped `withObservability({ name: 'ai.voice-order' }, withRateLimit(...))`.
- `src/app/api/v1/ai/demand-forecast/route.ts` — wrapped `withObservability({ name: 'ai.demand-forecast' }, withRateLimit(...))`.

### Frontend wiring (4 components + 1 store)
- `src/store/app-store.ts` — Extended `ViewKey` union with `del-dashboard` + `del-order-detail`. Added `case 'DELIVERY_PARTNER': return 'del-dashboard'` to `defaultViewForRole` so a delivery partner's first view is their dashboard.
- `src/components/app/app-shell.tsx` — Imports `DeliveryViews` and renders it when `session.role === 'DELIVERY_PARTNER'`.
- `src/components/app/layout/sidebar.tsx` — Imports `Truck` icon, adds `deliveryNav(t)` function (single item: `del-dashboard` → `t('delivery.dashboard')`), wires it into both the desktop Sidebar and the mobile MobileNav for the DELIVERY_PARTNER role.
- `src/components/app/realtime-provider.tsx` — Added `s.on('delivery:update', ...)` → dispatches `swasth:delivery-update` window event so the delivery dashboard + order detail can refresh on live delivery events.

### Login + seed (2)
- `src/components/app/login.tsx` — Added `{ role: 'DELIVERY_PARTNER', email: 'delivery@swasth.in', label: 'Delivery — Rajesh Kumar' }` to `DEMO_ACCOUNTS`.
- `prisma/seed.ts` — Created `deliveryUser` (email `delivery@swasth.in`, phone `9123456785`, name `Rajesh Kumar`, role `DELIVERY_PARTNER`, password hash `demo`). Updated user-count console.log (6 → 7) and added `Delivery: delivery@swasth.in` to the demo-login console output.

### i18n (1)
- `src/lib/i18n.ts` — Added ~60 new keys for the `delivery.*` namespace in BOTH the English and Hindi/Devanagari dicts. Covers: dashboard title/subtitle, stat-tile labels (assigned, in transit, delivered today, earnings mock), empty/error states, OTP reminders + instructions, status labels for all 7 delivery states (ASSIGNED/ACCEPTED/AT_PHARMACY/PICKED_UP/IN_TRANSIT/ARRIVED/DELIVERED), action labels (Accept/At pharmacy/Picked up/In transit/Arrived/Delivered), pickup/drop labels, map title + aria label + disclaimer, item column headers, payment method labels (COD/UPI), amount-to-collect, COD note, OTP label + hint + verify label + placeholder + instructions, verify-and-deliver button, complete message, no-next message, delivered toast, not-found.

## Coding standards (all files)
- `'use client'` at top of every frontend file (views, dashboard, order-detail).
- Named exports exactly as specified: `DeliveryViews`, `DeliveryDashboard`, `DeliveryOrderDetail`, `log`, `withObservability`, `newRequestId`, `getOrNewRequestId`, `withRequestId`, `REQUEST_ID_HEADER`.
- All API routes use `runtime = 'nodejs'`, `await requireRole(req, [...])` for auth, audit-log every sensitive action.
- All async ops in frontend wrapped in try/catch with `toast.error(e.message)`.
- Loading / empty / error / not-found states via shared `LoadingState`, `EmptyState`, `ErrorState`.
- shadcn/ui components only (Card, CardContent, CardHeader, CardTitle, Button, Input, Label, Table, Badge).
- ARIA labels on every icon-only button and on the map placeholder (`role="img"`).
- Responsive: mobile-first, grids use `grid-cols-2 sm:grid-cols-4`, lists scroll with `max-h-96 overflow-y-auto`, mobile bottom nav and desktop sidebar both wired.
- Healthcare palette only (emerald/teal/amber/rose/zinc — NO indigo/blue).
- All UI strings via `useT()` (with English + Hindi translations added).
- No inventory reservation / row-locking implemented (per the explicit MVP scope note in the spec).

## Verification

- `bun run lint` → 0 errors, 0 warnings.
- `bunx tsc --noEmit` → only 4 pre-existing errors in files NOT touched by this task (`examples/websocket/server.ts`, `skills/image-edit/scripts/image-edit.ts`, `skills/stock-analysis-skill/src/analyzer.ts`, `src/lib/auth.ts`). 0 errors in any new file.
- DB reseeded (deleted `db/custom.db`, ran `bun run db:push`, ran `bun run prisma/seed.ts`). Seed output reports `Users: 7 (patient, 3 pharmacy admins, doctor, admin, delivery partner)` and lists the delivery demo login.
- Dev server restarted (`pkill -f "next dev"; setsid bash -c 'bun run dev > /tmp/next.log 2>&1 < /dev/null &'`) to pick up the new DB file inode. Health: `GET /` → 200.
- Realtime mini-service restarted (`cd mini-services/realtime-service && setsid bash -c 'bun --hot index.ts > /tmp/realtime.log 2>&1 < /dev/null &'`) so the `delivery:update` relay works.

### End-to-end curl tests with real JWT-cookie auth

**Health**: `GET /api/v1/health` → 200 with `{"status":"ok","timestamp":"…","db":"connected","version":"1.0.0"}` and `x-request-id` header.

**Observability**: every observed route now emits a single JSON log line to console, e.g.:
```
{"time":"…","level":"info","requestId":"…","route":"orders.create","method":"POST","path":"/api/v1/orders/create","status":200,"latencyMs":90,"userId":"…","role":"PATIENT","msg":"orders.create POST 200"}
```
All responses from observed routes carry an `x-request-id` header.

**Delivery partner login**: `POST /auth/login` with `delivery@swasth.in / demo` → 200 + `swasth-token` cookie + `x-request-id` header. Body has `session.role=DELIVERY_PARTNER`, `session.name=Rajesh Kumar`.

**Delivery orders list**: `GET /api/v1/delivery/orders` (with delivery cookie) → 200 with the seeded `ORD-100002` (status `OUT_FOR_DELIVERY`, delivery.status `IN_TRANSIT`, delivery.otp `9210`, patient Rahul Sharma + phone, pharmacy MediPlus, items + payment).

**Delivery location ping**: `POST /api/v1/delivery/orders/{id}/location` with `{lat,lng}` → 200 `{ok:true, lat, lng, orderId}`. Audit log row created with action `DELIVERY_LOCATION_PING`.

**Delivery status flow with OTP**:
- `POST .../status {status: DELIVERED}` (no OTP) → 400 `INVALID_TRANSITION 'Cannot transition from IN_TRANSIT to DELIVERED'` (must go through ARRIVED first).
- `POST .../status {status: ARRIVED}` → 200, `deliveryStatus=ARRIVED`, `order.status` still `OUT_FOR_DELIVERY` (delivery-only step).
- `POST .../status {status: DELIVERED, otp: "0000"}` (wrong OTP) → 400 `INVALID_OTP 'Incorrect OTP. Please re-check with the customer.'`
- `POST .../status {status: DELIVERED, otp: "9210"}` (correct OTP fetched via GET) → 200, `deliveryStatus=DELIVERED`, `order.status=DELIVERED`.

**Order idempotency**:
- `POST /orders/create` (no idempotencyKey) → 200, server returns a freshly-minted UUID as `idempotencyKey`.
- `POST /orders/create` with `idempotencyKey="test-key-…"` → first call creates `ORD-189006`. Second call with the same key returns the SAME `ORD-189006` with `idempotentReplay: true` and no new order created.

**Lab order idempotency**: first POST creates `LAB-315972`; second POST with same key returns `LAB-315972` + `idempotentReplay: true`.

**Appointment idempotency**: first POST creates `APT-102428`; second POST with same key returns `APT-102428` + `idempotentReplay: true`.

**Medicine request idempotency**: first POST creates request `cmu5g6v2q001bkty36efgjhyc`; second POST with same key returns the SAME request + `idempotentReplay: true` — and (importantly) the duplicate-broadcast to pharmacies was skipped.

**Patient smoke test**: `GET /api/v1/orders` with patient cookie → 200 with the seeded orders (regression — order status semantics unchanged).

## Stage summary

Three feature areas complete end-to-end:

### Feature 1 — Delivery Partner UI
- 4 new API routes under `/api/v1/delivery/` (orders list, [id] detail, [id]/status with OTP-gated DELIVERED, [id]/location audit-log ping).
- 3 new frontend components (`DeliveryViews`, `DeliveryDashboard`, `DeliveryOrderDetail`) — full status flow, OTP verification, map placeholder, tel: link to patient, responsive, i18n'd, ARIA-labeled, healthcare palette only.
- Sidebar + MobileNav + app-shell wired for DELIVERY_PARTNER role.
- Seed includes `delivery@swasth.in / demo` (Rajesh Kumar); login screen offers it as a quick demo login.
- Realtime provider now relays `delivery:update` events.
- ~60 new i18n keys (English + Hindi).

### Feature 2 — Transactions + Idempotency + Concurrency
- Schema: `idempotencyKey String? @unique` added to `Order`, `LabOrder`, `Appointment`, `MedicineRequest`. Backward compatible (NULL for existing rows).
- `orders/create` wrapped in `db.$transaction()` so Order + items + statusHistory + payment + delivery all succeed or fail atomically.
- `orders/[id]/status` (the implicit payments endpoint) wrapped in `db.$transaction()` so the order status + history + payment + delivery updates are atomic.
- All four create endpoints (orders, lab-orders, appointments, medicine-requests) accept an `idempotencyKey` and replay the existing record on collision (with `idempotentReplay: true` flag). When no key is provided, the server mints a UUID and returns it so clients can replay safely.
- Inventory reservation / row-locking deliberately skipped per the explicit MVP scope note in the task spec.

### Feature 3 — Observability
- `src/lib/logger.ts` — pino-style structured JSON logger (info/warn/error) with normalized `err` field (name/message/stack). Server-only, never throws.
- `src/lib/request-id.ts` — per-request ID generation + inbound-header echo + `withRequestId()` header-attaching helper.
- `src/lib/with-observability.ts` — composable HOF that generates request ID, best-effort reads session for userId/role logging, attaches `x-request-id` to the response, logs every request (method/path/status/latencyMs/route), and on uncaught error returns a 500 with the request_id in the body.
- Applied to all "important" routes named in the spec: `auth.login`, `orders.create`, `orders.updateStatus` (payments), `support.chat`, `ai.prescription-ocr`, `ai.medicine-match`, `ai.voice-order`, `ai.demand-forecast`. Plus: `health`, `lab-orders.create`, `appointments.create`, `medicine-requests.create`, and all 4 delivery routes — 13 routes total.
- `GET /api/v1/health` — public health check returning `{ status, timestamp, db, version }` with HTTP 200/503.

Lint clean, TS clean (no new errors), DB reseeded, dev server + realtime service restarted. All endpoints tested end-to-end with real JWT-cookie auth. Healthcare palette only (emerald/teal/amber/rose/zinc — NO indigo/blue). Every sensitive delivery action audit-logged. OTP-verified delivery handover. Idempotency prevents duplicate orders, lab bookings, appointments, and medicine-request broadcasts.
