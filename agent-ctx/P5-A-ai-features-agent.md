# Task P5-A — AI Features (Re-verification + minor type fix)

## Agent
ai-features-agent (verification pass)

## Task ID
P5-A

## Context
- Re-verified that all 4 AI features (Prescription OCR, Medicine Matching, Voice Ordering, Demand Forecast) were already built end-to-end by the previous P5-A agent pass (see existing `/home/z/my-project/worklog.md` entry).
- Previous agent-ctx file at `/home/z/my-project/agent-ctx/P5-A-ai-features-agent.md` already documents the full file inventory + design decisions.
- This pass performs final verification + a small clarity fix.

## Files verified (all present + working)
### 4 API routes (`runtime = 'nodejs'`, all use `await requireSession/requireRole`, all audit-log BEFORE invoking the LLM/VLM/ASR)
- `src/app/api/v1/ai/prescription-ocr/route.ts` — POST, multipart file OR JSON imageUrl, VLM `glm-4.5v` strict-JSON extraction
- `src/app/api/v1/ai/medicine-match/route.ts` — POST `{ query }`, fetches ≤500 medicines, LLM returns top-3 with confidence
- `src/app/api/v1/ai/voice-order/route.ts` — POST multipart `audio`, ASR then LLM intent detection
- `src/app/api/v1/ai/demand-forecast/route.ts` — POST `{ pharmacyId? }`, LLM returns narrative + forecasts per medicine

### 3 frontend views
- `src/components/app/patient/prescription-ocr.tsx` — `PrescriptionOcrView` (drag-drop, AI extract, editable review form, save to /prescriptions, amber disclaimer)
- `src/components/app/patient/voice-order.tsx` — `VoiceOrderView` (MediaRecorder mic, ASR + LLM, intent badge, entities chips, Take action button)
- `src/components/app/pharmacy/forecast.tsx` — `PhForecastView` (auto-generate on mount, narrative + table, color-coded recommendations)

### Modified existing files (verified)
- `src/components/app/patient/prescriptions.tsx` — has "Scan with AI" CTA card at top → routes to `prescription-ocr` view
- `src/components/app/patient/find-medicine.tsx` — has 800ms-debounced AI suggestions panel above results (now with corrected `AiMatch[]` type)
- `src/components/app/patient/home.tsx` — has "Voice Order" quick action (Mic icon, rose tile) → routes to `voice-order`
- `src/components/app/patient/views.tsx` — routes `prescription-ocr` and `voice-order`
- `src/components/app/pharmacy/views.tsx` — routes `ph-forecast`
- `src/components/app/layout/sidebar.tsx` — has "AI Forecast" nav item (TrendingUp icon) for pharmacy users
- `src/store/app-store.ts` — ViewKey union includes `prescription-ocr`, `voice-order` (patient) + `ph-forecast` (pharmacy)
- `src/lib/i18n.ts` — has ~80 new keys under `ai.*` namespaces (English + Hindi, Devanagari) + `phdash.forecast` + `ai confidence.high/medium/low`

## Fix applied this pass
- `src/components/app/patient/find-medicine.tsx` line 149 — corrected the `api.post` type parameter from `{ matches: AiMatch }` (singular, misleading) to `{ matches: AiMatch[] }` (array, accurate). Removed the `as unknown as AiMatch[]` cast since the new type makes it unnecessary. Runtime behavior unchanged; TS now correctly types `data.matches` as an array.

## Verification
- `bun run lint` → 0 errors, 0 warnings
- `bunx tsc --noEmit` → 4 pre-existing errors in files NOT touched by P5-A (`examples/websocket/server.ts`, `skills/image-edit/scripts/image-edit.ts`, `skills/stock-analysis-skill/src/analyzer.ts`, `src/lib/auth.ts`). 0 errors in any AI-feature file.
- `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/` → `200`. Next.js dev server is running and serving the SPA correctly. Recent `/tmp/next.log` shows successful `GET / 200` responses, `GET /api/v1/notifications 200`, `POST /api/v1/pharmacies/.../inventory/import 200`.

## Safety / compliance (re-verified)
- Every AI API route uses `runtime = 'nodejs'` and `await requireSession/requireRole` (async helpers).
- Every AI call is audit-logged BEFORE invoking the SDK so the record survives LLM/ASR/VLM failures.
- AI never prescribes/diagnoses: prescription-ocr returns a `warning` string + has a double-disclaimer banner; voice-order routes emergency language to "call 112"; demand-forecast disclaims "combine with your judgment".
- `z-ai-web-dev-sdk` is only ever imported via `const ZAI = (await import('z-ai-web-dev-sdk')).default; const zai = await ZAI.create();` — server-side only. No client-side AI SDK imports.
- Healthcare palette only: emerald/teal/amber/rose/zinc. NO indigo/blue anywhere in AI feature files.
- All frontend files: `'use client'` at top, named exports exactly as specified, `useT()` for strings, shadcn/ui components, try/catch + `toast.error`, loading/empty/error states, responsive (mobile cards + desktop tables), ARIA labels on icon-only buttons.
- Multipart form requests (prescription-ocr, voice-order) use raw `fetch()` not `api.post` (api-client hard-codes `Content-Type: application/json`).
