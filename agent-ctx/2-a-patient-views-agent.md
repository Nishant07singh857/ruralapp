# Task 2-a — Patient Views (except home.tsx)

**Agent:** patient-views-agent
**Task ID:** 2-a
**Scope:** All patient views EXCEPT `home.tsx` (which was already built by a previous agent)

## Files created (14)
1. `src/components/app/patient/find-medicine.tsx` — `FindMedicine` — geolocation-aware medicine search with radius slider (5–50 km), debounced 350 ms, per-pharmacy pills, expand-to-show-all, Add-to-cart, broadcast CTA.
2. `src/components/app/patient/medicine-detail.tsx` — `MedicineDetail` — full medicine info card + Rx warning + responsive availability table (mobile cards / desktop table) + Add-to-cart + Broadcast CTA.
3. `src/components/app/patient/pharmacies.tsx` — `PharmaciesView` — verified pharmacy grid with rating, hours, distance, verified badge; click opens Dialog with full inventory + summary tiles.
4. `src/components/app/patient/prescriptions.tsx` — `PrescriptionsView` — list of Rx cards with status; Upload Dialog with doctor/date/URL/notes + dynamic items list; click opens detail Dialog with items table.
5. `src/components/app/patient/request-create.tsx` — `RequestCreate` — form: medicineName (prefilled from `viewParams.medicineName`), quantity, radiusKm slider, notes, prescription Select; uses geolocation; submits → `request-list`.
6. `src/components/app/patient/request-list.tsx` — `RequestList` — list of patient's broadcasts with status badge, response count, radius; live-updates via `useRealtimeRequests`; Create-new CTA.
7. `src/components/app/patient/request-detail.tsx` — `RequestDetail` — request summary + sortable pharmacy responses (price asc / ETA asc); Select-and-order button → POST `/select` + `addToCart` + navigate to cart; live updates.
8. `src/components/app/patient/orders.tsx` — `OrdersView` — All/Active/Completed Tabs; order cards with status badge, fulfilment icon (Truck/Store), payment pill, ETA; live-updates via custom `swasth:order-status` event.
9. `src/components/app/patient/order-detail.tsx` — `OrderDetail` — header + items table + pricing breakdown + payment info + delivery info (incl. OTP) + vertical status timeline; `useRealtimeOrder` live updates + toast; Cancel (AlertDialog) + Reorder buttons.
10. `src/components/app/patient/cart.tsx` — `CartView` — grouped-by-pharmacy items with qty stepper + remove; summary card with subtotal, delivery (₹30), platform ₹10, GST 5%, coupon (`SWASTH10` = 10% off), total; Proceed to checkout + Clear cart.
11. `src/components/app/patient/checkout.tsx` — `CheckoutView` — DELIVERY/PICKUP RadioGroup + address/pincode + payment method (UPI/CARD/NETBANKING/COD) + optional Rx Select; places one order per pharmacy in parallel via `Promise.all`; clears cart; navigates to orders.
12. `src/components/app/patient/family.tsx` — `FamilyView` — family member cards with avatar/initials, relationship badge, dob, gender; Add member Dialog.
13. `src/components/app/patient/records.tsx` — `RecordsView` — Consent card + Tabs (Prescriptions, Medication history from delivered orders, Family). Per-tab empty states.
14. `src/components/app/patient/doctors.tsx` — `DoctorsView` — doctor cards (name, specialty, qualification, registration #, experience, languages, rating, fee); Book consultation Dialog with date/slot Select + reason; submit shows success toast (no backend — V2 scope).

## Other changes
- `src/store/app-store.ts` — added `'doctors'` to `ViewKey` union. The previously-built `views.tsx` and `home.tsx` already used `'doctors' as const` but the ViewKey type didn't include it, causing TS2678/TS2345 errors. Minimum necessary fix to make the patient router compile.

## Patterns followed
- `'use client'` at top of every file.
- Named exports exactly as specified.
- `useT()` for all visible strings; passed `t` to shared components (`AvailabilityPill`).
- shadcn/ui components from `@/components/ui/*`.
- All async ops wrapped in try/catch with `toast.error(e.message)`.
- Loading/empty/error states for every data view via shared `LoadingState`/`EmptyState`/`ErrorState`.
- Responsive: mobile cards + desktop grids/tables.
- Healthcare palette only (emerald/teal/amber/rose/zinc/violet/purple/sky). NO indigo or blue.
- Realtime used for: requests list/detail (`useRealtimeRequests`), orders list (custom `swasth:order-status` event), order detail (`useRealtimeOrder` with toast on status change).
- Reorder button on order detail re-adds all items to cart.
- Coupon `SWASTH10` (10% off subtotal) supported in cart and checkout.
- Multi-pharmacy checkout creates one order per pharmacy in parallel.

## Verification
- `bun run lint` — 0 errors, 3 warnings (all in pre-existing files: `prisma/seed.ts`, `chat-widget.tsx`, `realtime-provider.tsx` — NOT in any of my files).
- `npx tsc --noEmit` — 0 errors in any patient/* file. Remaining TS errors are in pre-existing files unrelated to my task (websocket examples, skill scripts, support/chat route, and missing `pharmacy/views` / `doctor/views` / `admin/views` modules which belong to subsequent agent tasks).

## What's next for other agents
- Pharmacy views (`@/components/app/pharmacy/views`) — Task 2-b
- Doctor views (`@/components/app/doctor/views`)
- Admin views (`@/components/app/admin/views`)
These three are currently causing `Module not found` errors in `app-shell.tsx` — they need to be created by the respective agents.
