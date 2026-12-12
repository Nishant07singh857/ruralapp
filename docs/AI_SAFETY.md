# AI safety — implementation status (truthful)

All four AI routes (`prescription-ocr`, `voice-order`, `medicine-match`,
`demand-forecast`) pass through `src/lib/ai-guard.ts` before any provider call:

1. **Auth required** (route role checks + guard re-check).
2. **Provider DPA fail-closed in prod**: `AI_PROVIDER_NAME` +
   `AI_PROVIDER_DPA_CONFIRMED=true` required, else 503
   `AI_PROVIDER_NOT_CONFIGURED`. No PHI goes to a processor without a DPA.
3. **DPDP consent**: patient callers need active `AI_PROCESSING` consent
   (403 `AI_CONSENT_REQUIRED`, UI prompts to Privacy & Consents). Staff
   inside care delivery (routed prescription OCR, pharmacy forecast with
   aggregated stock/sales and no patient PHI) use the documented
   `staff-care` basis.
4. **Quota + cost cap**: per-user/day (`AI_DAILY_QUOTA_PER_USER`,
   `AI_DAILY_COST_CAP_PAISE_PER_USER`, per-feature cost estimates).
   Counted in `AiUsage` once migrated; until then production fails closed
   and dev uses a per-process counter (real limit, not durable).
5. **Schema-validated output**: provider JSON is fence/prose-repaired then
   strictly zod-parsed. Invalid = typed `AI_OUTPUT_INVALID` + manual
   fallback, never silently coerced. Medicine-match display strings come
   from our DB, never the model; invented ids are dropped.
6. **Confidence + human review**: OCR confidence (provider-reported or
   field-completeness), match/forecast/voice confidence; below
   `AI_LOW_CONFIDENCE_THRESHOLD` (default 0.6) → `needsReview: true`,
   `AI_LOW_CONFIDENCE` code, enqueued to `AiReviewItem` (admin queue in
   Audit view; audit-logged until the model lands). OCR always carries
   "pharmacist must verify before dispensing".
7. **Prompt versioning**: `PROMPT_VERSIONS` per feature, stamped in audit
   metadata and response `meta`. Bump on prompt change.
8. **Typed errors**: `AI_UNAUTHENTICATED / AI_CONSENT_REQUIRED /
   AI_QUOTA_EXCEEDED / AI_COST_CAP_EXCEEDED / AI_PROVIDER_NOT_CONFIGURED /
   AI_OUTPUT_INVALID / AI_PROVIDER_ERROR / AI_LOW_CONFIDENCE`, each with a
   `fallback` manual path the UI can show. Provider error messages are not
   leaked to clients. Raw user query text is no longer audit-logged
   (length only); review payloads are minimised (no image/audio/full PHI).

Eval fixtures: `tests/fixtures/ai-eval.json` (synthetic recorded-shape
outputs) asserted in `tests/unit/ai-guard.test.ts`. Add anonymised real
failures from the review queue there.

Honest gaps: no provider-side retention/region verification in code (that's
the DPA itself); cost figures are estimates, not billed usage; confidence
is heuristic, not calibrated; no red-team/prompt-injection suite yet —
inputs are images/audio/short queries and outputs are schema-bound, which
limits but does not eliminate injection impact.
