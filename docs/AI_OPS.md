# AI Operations layer — architecture (10/10 phase)

Human-in-the-loop AI ops for every role. **AI drafts, humans decide and
act.** There is no code path that auto-sends a message, auto-dispenses,
auto-prescribes/diagnoses, auto-substitutes, auto-orders, blocks an
account, or releases/holds payment.

Specialist playbooks applied: AI Engineer, Backend Architect, AppSec
Engineer, Support Responder (agency skills).

## Envelope contract (`src/lib/ai-ops/core.ts`)

Every output is an `AiOpsDraft`:

- `status: DRAFT` → `APPROVED | REJECTED | ESCALATED | UNDONE`
  (state machine `applyDecision`; invalid transitions rejected).
- `confidence` 0–1 (heuristic from data completeness/match strength, not
  calibrated), `confidenceBand`, `needsReview` below 0.6 (same threshold
  as `src/lib/ai-guard.ts`).
- `requiresHumanApproval: true`, `autoSend: false`, `autoExecute: false`
  (literal types; `assertNoAutoExecute` throws if violated).
- `humanNextStep`, `undoPath`, `escalatePath`, minimised `sources`
  (ids/counts only), `warnings`, `audit` action + minimised metadata.

Approval records the decision + audit entry only. The human then performs
the real action in the existing flow (pharmacy response, Rx signing,
report sharing, settlement approval, messaging).

## Copilots (`src/lib/ai-ops/`)

| Module | Kinds | Human gate |
|---|---|---|
| `pharmacy.ts` | offer-reply draft, stock/expiry alerts, Rx OCR assist (reuses `ocrConfidence`, schedule classification) | pharmacist approves; never auto-send/auto-dispense; Schedule X/H/H1 flagged |
| `doctor.ts` | visit-summary draft, Rx draft | doctor signs; diagnosis/medicines never inferred — blanks stay `[doctor to fill]` |
| `lab.ts` | report summary in patient language (en/hi/mr/bn/ta), critical-value alert | lab approves; values restated vs lab-supplied ranges; critical = lab flag/limits only, thresholds never invented |
| `delivery.ts` | route-batching suggestion, ETA message drafts | partner/dispatcher confirms and sends |
| `support.ts` | FAQ/order-status answers, template + retrieval from real order state, picker languages | emergency (112) / medical / unknown / no-order escalate to human ticket with minimised context |
| `admin.ts` | fraud signals, licence expiry (reuses `licence.ts`), settlement anomalies (recompute + outliers), demand-forecast surfacing (7d-from-30d rule) | admin/finance investigates; nothing blocked/paid automatically |
| `patient.ts` | refill/adherence (reuses `refill.ts`), price/generic suggestion (reuses `generic-substitutes.ts`) | patient/pharmacist confirms; never auto-order/auto-substitute |

Deterministic drafts are templates over real supplied/retrieved data.
They never invent medical content: missing fields lower confidence and
stay blank.

## API (`src/app/api/v1/ai-ops/`)

- `POST /draft` — auth + per-kind role gate (`AI_OPS_ROLE_GATES`), zod
  payload per kind, rate-limited, observability-wrapped. Loads real data
  where applicable (own-pharmacy inventory, own deliveries, own/latest
  order for support, admin aggregates), writes an `AuditLog` entry
  (`AI_OPS_DRAFT_<KIND>`, minimised metadata — no draft text/PHI).
- `POST /decision` — `APPROVE | REJECT | ESCALATE | UNDO`, role-gated,
  audit-logged (`AI_OPS_DECISION_<…>`). `ESCALATE` creates a
  `SupportTicket` (SLA due times from `support-sla.ts`, escalation level
  1) + `Notification` to admins. Response always carries
  `executed: false`.
- `GET /status` — engine, vendor-gate state, kinds allowed for your role.

Ownership scoping: pharmacy kinds use the session pharmacy, delivery
kinds the session partner, patient support/refill the session patient,
lab kinds the session lab; admins may query wider. Cross-tenant ids are
rejected (403/404-style payload errors), never silently honoured.

## PHI consent + DPA gate (`src/lib/ai-ops/server.ts`, `core.vendorGate`)

- Deterministic drafts never leave the system → no vendor, no DPA needed.
  Basis per kind: staff acting inside care delivery (pharmacy/doctor/lab/
  delivery/admin) or the patient's own data (support/refill/generic).
- Vendor LLM enhancement is **fail-closed, env-gated**: requires
  `AI_OPS_LLM_ENABLED=true` + `AI_PROVIDER_NAME` +
  `AI_PROVIDER_DPA_CONFIRMED=true` + `AI_PROVIDER_API_KEY` (same contract
  as `ai-guard.ts`), and patient-PHI vendor processing additionally
  requires active `AI_PROCESSING` consent (`checkConsent`). Until a
  vendor adapter is wired and reviewed, `vendorGate` still returns
  disabled (`AI_OPS_VENDOR_ADAPTER_NOT_WIRED`) — callers use the
  deterministic draft. Requesting `vendorRequested: true` today returns
  503 with a typed code + fallback, never a silent vendor call.
- Existing provider routes (OCR/voice/match/forecast) keep using
  `guardAiRequest` unchanged.

## UI

`src/components/app/common/ai-ops-panel.tsx` mounted in pharmacy, doctor,
lab, delivery and admin dashboards + patient support. Shows confidence,
warnings, next step; Approve/Reject/Escalate/Undo buttons call the
decision API. Labels are inline Hinglish/English for now — i18n packs
were intentionally not touched in this phase; add keys when packs are
next edited. Support/lab/ETA answer text itself is already localised in
en/hi/mr/bn/ta (beta-quality for mr/bn/ta, like the dictionaries).

## Persistence — schema needs (not edited in this phase)

Reused as-is: `AuditLog` (hash-chained), `SupportTicket`,
`SupportMessage`, `Notification`, `AiUsage`, `AiReviewItem`.
Documented future schema (parent/schema owner to add):

```prisma
model AiOpsDraft {
  id           String   @id @default(cuid())
  kind         String   // AiOpsKind
  status       String   @default("DRAFT") // DRAFT/APPROVED/REJECTED/ESCALATED/UNDONE
  actorId      String
  actorRole    String
  resourceType String?
  resourceId   String?
  confidence   Float
  engine       String   @default("deterministic")
  payload      String   // minimised JSON draft; PHI-minimise, retention policy required
  decidedBy    String?
  decidedAt    DateTime?
  ticketId     String?  // escalation SupportTicket
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
  @@index([status, createdAt])
  @@index([actorId, createdAt])
}
```

Until it lands, draft state lives in the client + audit log (decision
endpoint takes `currentStatus` from the client; this is a UX state
machine, not an authorisation boundary — no execution depends on it).
With the model, decisions should load/transition the stored draft and
ignore client-supplied status.

Also future: extend `AiUsage.feature` / `AiReviewItem.feature` enums to
AI-ops kinds when a vendor adapter lands (quota/cost/review queue reuse).

## Fail-closed list

1. Vendor LLM enhancement — disabled without env + DPA + key, and until a
   reviewed adapter is wired.
2. Patient-PHI vendor processing — blocked without `AI_PROCESSING` consent.
3. Lab critical values — only lab-supplied flags/limits; no invented thresholds.
4. Doctor diagnosis/Rx items — blank when not doctor-supplied.
5. Generic equivalence — catalogue-proven only (existing lib contract);
   Schedule X never substituted.
6. Support medical/emergency/unknown — escalate, never answer medically.
7. Settlement/fraud signals — surface only; money/account actions stay human.
8. Audit write failure — draft still returned with `auditWritten: false`
   (visible, not silent).

## Tests

`tests/unit/ai-ops.test.ts` — confidence/needsReview, no-auto-send
guards, decision state machine, vendor gate, audit minimisation,
escalation ticket+SLA+notification, support answers from a fixture order
(en/hi/ta), emergency/medical escalation, fraud/licence/settlement/
demand detectors, refill/generic no-auto guarantees.
