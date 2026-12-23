# DPDP Act 2023 — implementation status (truthful)

## What works today (existing tables)
- **Consent purposes** (`src/lib/consent.ts`): `checkConsent(patientId, purpose, grantee)`
  reads the DB on every call — no cache, so revocation/expory applies on the
  next request. Purposes: PRESCRIPTION_SHARE, LAB_SHARE, HEALTH_RECORDS_SHARE
  (grantee must match), AI_PROCESSING (scope `AI_PROCESSING`, granteeType
  `AI_PROVIDER` — a blanket `ALL` consent does not imply it), MARKETING
  (scope `MARKETING`, granteeType `PLATFORM`; transactional care messages
  are not marketing).
- **Enforced at**: non-prescribing doctor reading a prescription
  (`GET /prescriptions/[id]`), patient AI features (OCR/voice/medicine-match
  via `src/lib/ai-guard.ts`), marketing sends (`sendMarketingMessage` is the
  only marketing entry point and refuses without consent).
- **Share = grant**: `POST /prescriptions/[id]/share` creates the consent.
  Grant/revoke write `ConsentEvent` + `AuditLog`.
- **Access/export**: `GET /api/v1/privacy/export` — own data JSON (profile,
  orders, prescriptions, lab, appointments, consents+events, reviews,
  family, refills, medicine requests), auth+ownership, 3/hour/user,
  audit-logged, secrets excluded.
- **Patient UI**: Privacy & Consents view — AI/marketing toggles, export
  download, erasure request, grievance form/tracking, officer contact.

## Schema (landed)
`DataRightsRequest`, `Grievance`, `AiUsage`, `AiReviewItem` exist in
`prisma/schema.prisma`; erasure request tracking, grievance storage and
the AI usage/review queues run on them (the erasure executor
`executeErasure` and admin queue `GET/PATCH /api/v1/admin/privacy`
included). An earlier revision of this doc called them
"schema-pending" — that is no longer true.

## Erasure + legal retention
Request → admin review → approve → execute. Deleted/anonymised: profile,
patient PHI fields, unlinked prescriptions, consents, notifications, family
members, refills, medicine requests, review text. Retained under law
(documented in `erasurePlan()`): orders/payments/invoices (GST/tax books,
delivery address scrubbed), order-linked prescriptions (drug-sale records,
notes/document scrubbed), audit log (no PHI in metadata by policy).
Account deactivated, credentials/tokens wiped.

## Grievance
Submit/track via `/api/v1/privacy/grievances`; SLA stamped at creation:
acknowledge ≤72h, resolve ≤30 days. Officer identity comes from the
single legal config (`NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_NAME/EMAIL/
PHONE`, `src/lib/legal-entity.ts`; `GRIEVANCE_OFFICER_*` remains a
server-only override) — must be set in production; until then the UI
says contact will be published (not a fake name).

## Legal publication (owner action, launch blocker)
Every published legal detail — entity name, registered address, GSTIN,
grievance officer, jurisdiction/arbitration seat, support/security
contacts, domain, DPDP notice version + effective date — is read from
`NEXT_PUBLIC_LEGAL_*` env vars via `src/lib/legal-entity.ts` and nowhere
else. The values are currently **OWNER-TO-FILL**: the owner must supply
the real registered details (and a lawyer-reviewed notice) before
launch. Until then legal pages show an honest OWNER-TO-FILL placeholder
— never an invented entity, GSTIN, address or officer — and
`legalEntityDetails().missing` lists exactly which fields are absent
for ops visibility. No DPDP publication claim may be made while any
field is missing.

## Not yet done / honest gaps
- Consent notice text is plain-language but not lawyer-reviewed.
  Notice-version STRUCTURE landed in batch C: the version + effective
  date live in the single legal config (`NEXT_PUBLIC_LEGAL_NOTICE_*`,
  `src/lib/legal-entity.ts`), are published on every legal page, and
  every consent grant/revoke audit record stamps
  `noticeVersion/noticeEffectiveDate/noticePending`. The version VALUE
  is still OWNER-TO-FILL (lawyer-reviewed notice) — until then stamps
  honestly record `noticePending: true`. There is still no dedicated
  notice-version column on `Consent` (audit-log metadata carries it).
- Children's data / guardian consent: not modelled.
- Data-principal correction workflow: profile edit exists; no tracked
  correction request type yet.
- Breach notification runbook: not in this partition.
- Legal entity / grievance officer / notice version values are
  OWNER-TO-FILL (see above) — structure is done, publication is not.
