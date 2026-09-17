# Task P6-A: Lab Module + Doctor Appointments

## Summary
- Added 2 labs (1 approved, 1 pending), 8 lab tests, 1 sample lab order to prisma/seed.ts.
- Created 8 lab API routes + 4 appointment API routes under /api/v1.
- Created 5 new frontend views: patient/labs, patient/lab-booking, patient/lab-orders, patient/appointments, patient/book-appointment, doctor/appointments.
- Wired ViewKey union, sidebar nav (patient + doctor), and views.tsx routers.
- Refactored patient/doctors.tsx to use new book-appointment flow.
- Updated i18n (English + Hindi) with ~80 new keys.
- Added lab/appointment status colors to common/states.tsx StatusBadge.
- Restarted dev server (setsid) because prior server had stale DB file descriptor from before reseed.

## Verification
- `bun run lint` → 0 errors / 0 warnings.
- `bunx tsc --noEmit` → only pre-existing errors (examples/websocket, skills/*, support/chat, lib/auth).
- End-to-end API test passed: patient booked lab order + appointment, doctor confirmed appointment.

## Notes for downstream agents
- If you modify the Prisma schema or reseed, restart the dev server (kill next-server PID + start with `setsid bash -c 'bun run dev > /tmp/next.log 2>&1 < /dev/null &'`) so it re-opens the current DB inode.
- All API helpers (getSession/requireSession/requireRole) are async — must `await` them.
- Lab and appointment status state machines are server-enforced; do not bypass.
- Healthcare palette only (emerald/teal/amber/rose/zinc) — NO indigo/blue.
