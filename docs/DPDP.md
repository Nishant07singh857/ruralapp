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

## Schema-pending (fail closed with 503 `DPDP_SCHEMA_PENDING`, never faked)
Erasure request tracking, grievance storage, AI usage/review queues need
`DataRightsRequest`, `Grievance`, `AiUsage`, `AiReviewItem` — exact models
in the partition handoff (`~/workspace/ruralapp-90d-parts/D-dpdp-ai.md`).
The erasure executor (`executeErasure`) and admin queue
(`GET/PATCH /api/v1/admin/privacy`) are written and activate on migration.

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
acknowledge ≤72h, resolve ≤30 days. Officer identity from
`GRIEVANCE_OFFICER_NAME/EMAIL/PHONE` env — must be set in production;
until then the UI says contact will be published (not a fake name).

## Not yet done / honest gaps
- Consent notice text/versioning per purpose (DPDP notice requirement) —
  UI copy is plain-language but not lawyer-reviewed; no notice-version column.
- Children's data / guardian consent: not modelled.
- Data-principal correction workflow: profile edit exists; no tracked
  correction request type yet.
- Breach notification runbook: not in this partition.
