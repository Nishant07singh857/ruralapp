# Consult room + assisted ordering (10/10 GAPS)

Core principle (papa): *"jo insan ko app nahi chalne aata hai unke liye
hai"* — assisted ordering is a core flow, not an edge case. See
`docs/QA_ZERO_LEARNING.md` for the UI checklist both flows follow.

## Consult room

- API: `GET/POST /api/v1/appointments/[id]/consult`
  (`consent | join | message | issue-prescription | complete`).
  Participants only — admins do **not** get chat access (PHI minimisation).
- UI: `src/components/app/common/consult-room.tsx`, routes
  `/app/appointments/[id]/consult` (patient) and
  `/doctor/appointments/[id]/consult` (doctor). Entry: one big button on
  the appointment card/detail. No raw meeting links anywhere (the old
  public `meet.jit.si/swasth-<code>` default was removed from booking).
- State machine (`src/lib/consult.ts`, unit-tested): WAITING → OPEN
  (join opens 10 min early, closes 15 min after scheduled end) → ENDED /
  CANCELLED. Doctor join transitions SCHEDULED/CONFIRMED → IN_PROGRESS
  (conditional update, race-safe). Prescription issuance only during/after
  the consult; it creates a VERIFIED `Prescription`, links
  `Appointment.prescriptionId`, notifies the patient. Chat is open before
  the consult and for 24 h after completion (follow-up questions).
- Consent: patient one-tap consent creates a `Consent` row
  (granteeType DOCTOR, scope CONSULT, expires 24 h after consult end).
  Existing HEALTH_RECORDS/ALL consent for that doctor also counts.
  Revoked/expired consent blocks chat + video for the patient.
- Video provider abstraction, env-gated fail-closed:
  - `CONSULT_VIDEO_PROVIDER=daily` + `DAILY_API_KEY` + `DAILY_DOMAIN`:
    private room created server-side, short-lived meeting token per
    participant (doctor = owner). Provider error → 502, chat still works.
  - `=jitsi` + `CONSULT_JITSI_DOMAIN` + `JITSI_JWT_SECRET`: signed HS256
    token (self-hosted Jitsi token auth). Public meet.jit.si only with
    explicit `CONSULT_ALLOW_PUBLIC_JITSI=true`.
  - Unset → honest `VIDEO_NOT_CONFIGURED`, chat-only. Never a
    public/guessable room.
  - CSP/Permissions-Policy in `next.config.ts` allow Daily/Jitsi frames
    and camera/mic for self + those providers only.
- Audit: consent, join, message (id only, no body), prescription,
  completion — all `AuditLog` rows.

### Storage reuse + schema needs (DB partition)

No schema change in this partition. Chat reuses
`SupportTicket(category=DOCTOR, subject=CONSULT:<appointmentId>)` +
`SupportMessage(senderRole=PATIENT|DOCTOR)`. Recommended dedicated
models when the DB partition next migrates:

```prisma
model ConsultMessage {
  id            String   @id @default(cuid())
  appointmentId String
  appointment   Appointment @relation(fields: [appointmentId], references: [id], onDelete: Cascade)
  senderId      String
  senderRole    String   // PATIENT | DOCTOR
  body          String
  createdAt     DateTime @default(now())
  @@index([appointmentId, createdAt])
}
model WebAuthnCredential {
  id           String   @id @default(cuid())
  userId       String
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  credentialId String   @unique
  publicKeyJwk String   // JSON
  signCount    Int      @default(0)
  label        String?
  createdAt    DateTime @default(now())
  @@index([userId])
}
```

Until then WebAuthn credentials live in `DomainEvent`
(aggregate `WebAuthnCredential`, latest event per credential wins) and
assisted-consent OTP records in `DomainEvent` (aggregate
`AssistedRequest`). Both are append-only and auditable; the migration is
a mechanical copy.

## Assisted ordering (ASHA / pharmacy / family on behalf)

- API: `POST /api/v1/assisted-requests` (assistant roles:
  PHARMACY_ADMIN, PHARMACIST, ASHA_WORKER, SUPPORT_AGENT) +
  `POST /api/v1/assisted-requests/[id]/verify { otp }`.
- UI: `src/components/app/pharmacy/assisted-order.tsx`
  (`/pharmacy/assisted`, entry button on pharmacy Customers).
  ASHA_WORKER role lands in the pharmacy shell (`PHARMACY_ROLES`).
- Safety design (`src/lib/assisted-ordering.ts`, unit-tested):
  1. Request created `PENDING_CONSENT` — **not broadcast**, invisible to
     pharmacies (no broadcast targets until consent).
  2. OTP SMS goes to **the patient's own phone** (MSG91 rail,
     fail-closed: no SMS config → 503 + request cancelled, nothing
     claimed sent). The patient reading out / entering the OTP **is**
     the consent.
  3. OTP is bound to the exact payload hash (patient + medicine +
     quantity + prescription + pincode): changing details invalidates it.
     5-min expiry, max 5 attempts, single-use, bcrypt-hashed at rest.
  4. Only the creating assistant (or admin) can verify.
  5. On consent: status → OPEN, radius broadcast, `Consent` row
     (scope ASSISTED_ORDER), patient notification (Hindi-first, names the
     assistant), audit rows for create + consent. The request appears in
     the patient's own list — assisted orders are never invisible.
  6. Schedule H/H1 prescription gating is unchanged downstream.
- Patient must already have an account (phone lookup). If not, the API
  says so in simple Hindi and directs to registration first — we never
  create a patient account silently on an assistant's say-so.

## Admin MFA step-up + WebAuthn (AppSec)

- `adminMfaGate()` (`src/lib/admin-mfa-gate.ts`): 30-min step-up
  freshness for sensitive mutations, wired into settlement payout
  approve, licence decisions (queue PATCH + pharmacy/doctor/lab/pharmacy-
  licence verify), and user role change. Experiment create/PATCH were
  already gated. Enforcement remains `ADMIN_MFA_REQUIRED`-gated
  (default off = no lockout during enrollment rollout).
- **Bug fixed:** `/auth/mfa/verify` returned `mfaAt` in the body but never
  stamped it into the JWT, so enforcement could never pass. It now
  re-issues the session cookie with the claim (`src/lib/session-stepup.ts`).
- Role change endpoint added (`PATCH /api/v1/admin/users`): SUPER_ADMIN
  only + MFA step-up, cannot change own role, revokes target sessions
  (`tokenVersion++`), audit-logged before/after.
- WebAuthn for SUPER_ADMIN (`POST /api/v1/auth/webauthn`,
  `src/lib/webauthn.ts`): real ceremonies, node:crypto only —
  attestation `none` only (packed etc. rejected), clientData
  challenge/origin/type checks, rpIdHash + UP/UV flags, COSE EC2/RSA key
  extraction, ES256/RS256 signature verification, signCount clone
  detection, single-use challenges (Redis when configured). Env-gated
  (`WEBAUTHN_RP_ID` + `WEBAUTHN_ORIGIN`), fail-closed 503. Successful
  passkey auth = MFA step-up (fresh `mfaAt` JWT).
