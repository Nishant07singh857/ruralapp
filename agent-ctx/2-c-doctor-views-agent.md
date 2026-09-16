# Task 2-c — Doctor Views (all of them)

**Agent:** doctor-views-agent
**Task ID:** 2-c
**Scope:** Build every doctor-side view for the Swasth dashboard.

## Files created (5)

1. `src/components/app/doctor/views.tsx` — `DoctorViews` — view router that switches between `doc-dashboard`, `doc-patients`, `doc-prescriptions`, `doc-create-rx`. Default → `DocDashboard`.
2. `src/components/app/doctor/dashboard.tsx` — `DocDashboard` —
   - Welcome card (emerald→teal gradient) with doctor name from `session.name`, specialty, rating (amber star), experience years, languages, and verification badge (green for APPROVED, amber for PENDING, rose for REJECTED). Data via `api.get('/profile')` which returns `user.doctor`.
   - 5 stat tiles (clickable where relevant): Today's appointments (mock 3), Total patients (unique patientId from prescriptions as proxy), Prescriptions issued, Earnings (mock ₹12,000), Follow-ups pending (mock 3).
   - Two-column main grid:
     - Today's appointments (mock data, "Mock data" amber badge). 3 entries with patient, time slot, reason.
     - Quick actions — 4 large buttons (Create Rx, View patients, All prescriptions, Renew Rx).
     - Recent prescriptions (top 6 from `api.get('/prescriptions')`) showing first medicine, patient name, status badge, date. Clickable → `doc-prescriptions` with `viewParams.id`.
     - Pending follow-ups (mock data, rose-themed) with patient, reason, due-in pill.
   - Footer freshness line + note about mock earnings/follow-ups.
3. `src/components/app/doctor/patients.tsx` — `DocPatients` —
   - Aggregates `api.get('/prescriptions')` by `patient.id` into unique patient cards (avatar initials, name, Rx count, recent medicines chips up to 6, last Rx date). Sorted by most recent first.
   - Summary tiles: total patients, total prescriptions, avg Rx per patient, recent-activity (last 30 days count).
   - Search by patient name.
   - Click card → Dialog showing all that patient's prescriptions with full items table (Medicine/Dosage/Duration/Qty), notes, status badges.
   - Empty state with CTA to `doc-create-rx`.
   - Header has a "+ Create prescription" button to navigate directly to create-rx.
4. `src/components/app/doctor/prescriptions.tsx` — `DocPrescriptions` —
   - Calls `api.get('/prescriptions')` and lists Rx cards: medicine summary (first med + "+N more" if multiple), patient name + doctor name, status badge, items summary line, date, "Document attached" badge if applicable, items count badge.
   - Tabs (All / Verified / Pending / Rejected) + search by patient name or medicine.
   - Click → Dialog with full details: patient info card, doctor info card (with specialty), document link, notes, full items table (Medicine/Dosage/Frequency/Duration/Qty).
   - Auto-opens the detail dialog when arriving with `viewParams.id` (e.g. from dashboard "View all" recent-prescriptions).
   - "+ Create prescription" button in header → `doc-create-rx`.
   - Empty state with CTA.
5. `src/components/app/doctor/create-rx.tsx` — `DocCreateRx` —
   - **Rose safety notice banner** at top: "AI never prescribes. This is a doctor-only action. Patient consent is recorded in audit log."
   - Patient card: Select populated with unique patients collected from `api.get('/prescriptions')` (grouped by patientId, displayed as patient name). When chosen → sets `patientId` + `patientName`. Also a patient-name free-text Input (the primary entry per spec). If the user enters a new name without selecting, the first known patient's ID is used as a fallback at submit time (with a toast informing them). Helper hint shows whether a real patient is linked or fallback will be used.
   - Issued date (defaults to today; `max=today` to prevent future dates) + Notes textarea in the same card.
   - Items card: dynamic rows with medicineName (Input with `<datalist>` populated from `api.get('/medicines?limit=200')` so the doctor sees suggestions), strength, dosage, frequency Select (OD / BD / TDS / QID / HS / SOS / STAT — each with a hint like "Twice a day"), duration, quantity (number), instructions. "Add item" button in card header. "Remove" icon button per row (disabled when only 1 row remains).
   - Action footer: Cancel (back to doc-prescriptions) + Issue prescription (submit). Submit calls `api.post('/prescriptions', { patientId, doctorName: session.name, issuedAt, notes, items })`. On success: toast + navigate to `doc-prescriptions`. The backend auto-marks DOCTOR-issued Rx as VERIFIED and uses `session.doctorId`.
   - Helper note at bottom explaining the audit log entry (PRESCRIPTION_CREATED) and auto-VERIFIED status with green badges.
   - Init parallel-fetches `/medicines?limit=200` and `/prescriptions`. Loading + error states.

## Patterns followed (matching Task 2-a patient views & 2-b pharmacy views)
- `'use client'` at top of every file.
- Named exports exactly as specified — `DoctorViews`, `DocDashboard`, `DocPatients`, `DocPrescriptions`, `DocCreateRx`. No default exports.
- `useT()` for all visible UI strings; passes through to `StatusBadge` via `t('rx.status.${status}')`.
- All async ops wrapped in try/catch with `toast.error(e.message)`. Parallel fetch via `Promise.all` where possible.
- Loading/empty/error states on every data-driven view via shared `LoadingState` / `EmptyState` / `ErrorState` from `@/components/app/common/states`. Skeletons used for grids (patients, prescriptions lists).
- `useAppStore` for `view`, `viewParams`, `setView`, `session` (for `doctorId`, `name`).
- shadcn/ui components from `@/components/ui/*` (Card, Button, Input, Label, Textarea, Select, Tabs, Dialog, Table, Avatar, Badge).
- Lucide icons throughout (`Stethoscope`, `CalendarClock`, `Users`, `FileText`, `Wallet`, `ShieldCheck`, `Star`, `PlusCircle`, `ClipboardList`, `Clock`, `User`, `Pill`, `TrendingUp`, `AlertCircle`, `RefreshCw`, `ChevronRight`, `Search`, `Save`, `ArrowLeft`, `X`, `Info`, `AlertTriangle`, `Loader2`, `Calendar`).
- Healthcare palette only — emerald/teal/amber/rose/zinc. NO indigo/blue. Verification badges use emerald (APPROVED), amber (PENDING), rose (REJECTED).
- Responsive: mobile-first cards/grids; touch-friendly targets; ARIA labels on icon-only buttons (Refresh, Remove item, Increase/Decrease etc.).
- Accessibility: semantic HTML (`<main>` handled by app-shell), `role="button"` + `tabIndex={0}` on clickable cards with keyboard handlers; `aria-label` on icon buttons; `role="alert"` on safety notice.
- "Mock data" badges clearly call out which sections are placeholder for the MVP (appointments, earnings, follow-ups) — no appointments/follow-ups/earnings tables exist in the schema yet.

## API endpoints used (verified against existing routes)
- `GET /profile` — current doctor's profile (user + doctor relation: specialty, qualification, rating, verificationStatus, languages, experienceYears). Used by dashboard welcome card.
- `GET /prescriptions` — returns prescriptions issued by this doctor (filtered by `session.doctorId` in the API). Used by dashboard (recent list), patients (aggregate by patientId), prescriptions (list + detail dialog data), create-rx (build the patient lookup Select).
- `GET /medicines?limit=200` — medicine master catalog. Used by create-rx to populate the `<datalist>` of medicine name suggestions.
- `POST /prescriptions` — issues a new digital prescription. Body: `{ patientId, doctorName, issuedAt, notes, items[] }`. The API auto-uses `session.doctorId` for DOCTOR role, sets `status='VERIFIED'`, `verifiedAt=now`, `verifiedBy=session.userId`, and writes a `PRESCRIPTION_CREATED` audit log entry.

## Sidebar nav already wired (no changes needed)
`src/components/app/layout/sidebar.tsx` already references `doc-dashboard`, `doc-patients`, `doc-prescriptions`, `doc-create-rx` via the `doctorNav()` helper. MobileNav slices to top 5 (currently only 4 doctor items, all shown).

## Verification
- `bun run lint` — **0 errors**, 3 warnings (all in pre-existing files: `prisma/seed.ts`, `chat-widget.tsx`, `realtime-provider.tsx`). NONE in any of my 5 doctor files.
- `npx tsc --noEmit` — 0 errors in any `src/components/app/doctor/*` file. Remaining TS errors are pre-existing (`examples/websocket`, `skills/*`, `support/chat/route.ts`) plus the expected `Module not found` for `@/components/app/admin/views` which belongs to the next agent task.
- Dev server log confirms `@/components/app/doctor/views` now resolves (the only remaining "Module not found" in `app-shell.tsx` is for `@/components/app/admin/views`).

## What's next for other agents
- Admin views (`@/components/app/admin/views`) — Task 2-d (or whatever number). This is still the only `Module not found` error in `app-shell.tsx`.
