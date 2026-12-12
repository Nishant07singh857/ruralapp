// AI Operations core (10/10 phase). Human-in-the-loop by construction.
//
// Every AI-ops output is a DRAFT envelope. There is deliberately no code
// path in this module (or its callers) that sends a message, dispenses,
// prescribes, diagnoses, or releases payment: `autoSend`/`autoExecute` are
// literal `false`, approval only records a human decision + audit entry,
// and the human then performs the real action in the existing flow
// (pharmacy response, prescription signing, settlement approval, ...).
//
// Deterministic/rule-based drafts are built only from real supplied data
// (templates + retrieval). They never invent medical content: missing
// fields stay blank / "[to fill]" and lower the confidence score.
// Vendor LLM enhancement is fail-closed and env-gated (see vendorGate).

export const AI_OPS_KINDS = [
  'pharmacy.offer-reply',
  'pharmacy.stock-expiry-alerts',
  'pharmacy.rx-ocr-assist',
  'doctor.visit-summary',
  'doctor.rx-draft',
  'lab.report-summary',
  'lab.critical-value-alert',
  'delivery.route-batching',
  'delivery.eta-message',
  'support.answer',
  'admin.fraud-signals',
  'admin.licence-expiry',
  'admin.settlement-anomalies',
  'admin.demand-forecast',
  'patient.refill-adherence',
  'patient.price-generic',
] as const
export type AiOpsKind = (typeof AI_OPS_KINDS)[number]

export type AiOpsLang = 'en' | 'hi' | 'mr' | 'bn' | 'ta'
export const AI_OPS_LANGS: AiOpsLang[] = ['en', 'hi', 'mr', 'bn', 'ta']
export function normalizeAiOpsLang(v: unknown): AiOpsLang {
  return (AI_OPS_LANGS as string[]).includes(String(v)) ? (String(v) as AiOpsLang) : 'hi'
}

/** Roles allowed to request each kind. Enforced again in the API route. */
export const AI_OPS_ROLE_GATES: Record<AiOpsKind, string[]> = {
  'pharmacy.offer-reply': ['PHARMACIST', 'PHARMACY_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
  'pharmacy.stock-expiry-alerts': ['PHARMACIST', 'PHARMACY_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
  'pharmacy.rx-ocr-assist': ['PHARMACIST', 'PHARMACY_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
  'doctor.visit-summary': ['DOCTOR', 'ADMIN', 'SUPER_ADMIN'],
  'doctor.rx-draft': ['DOCTOR'],
  'lab.report-summary': ['LAB_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
  'lab.critical-value-alert': ['LAB_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
  'delivery.route-batching': ['DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN'],
  'delivery.eta-message': ['DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN'],
  'support.answer': ['PATIENT', 'FAMILY_MEMBER', 'PHARMACIST', 'PHARMACY_ADMIN', 'DOCTOR', 'DELIVERY_PARTNER', 'LAB_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
  'admin.fraud-signals': ['ADMIN', 'SUPER_ADMIN'],
  'admin.licence-expiry': ['ADMIN', 'SUPER_ADMIN'],
  'admin.settlement-anomalies': ['ADMIN', 'SUPER_ADMIN'],
  'admin.demand-forecast': ['PHARMACIST', 'PHARMACY_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
  'patient.refill-adherence': ['PATIENT', 'FAMILY_MEMBER', 'PHARMACIST', 'PHARMACY_ADMIN', 'ADMIN', 'SUPER_ADMIN'],
  'patient.price-generic': ['PATIENT', 'FAMILY_MEMBER', 'PHARMACIST', 'PHARMACY_ADMIN', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'],
}

export function roleAllowedForKind(kind: AiOpsKind, role: string | null | undefined): boolean {
  return !!role && AI_OPS_ROLE_GATES[kind].includes(role)
}

export type DraftStatus = 'DRAFT' | 'APPROVED' | 'REJECTED' | 'ESCALATED' | 'UNDONE'
export type DraftDecision = 'APPROVE' | 'REJECT' | 'ESCALATE' | 'UNDO'

export interface AiOpsDraft<T = unknown> {
  kind: AiOpsKind
  status: DraftStatus
  /** 0..1 heuristic from data completeness / match strength. Not calibrated. */
  confidence: number
  confidenceBand: 'high' | 'medium' | 'low'
  /** Below the ai-guard threshold (default 0.6) a human must look closely. */
  needsReview: boolean
  requiresHumanApproval: true
  autoSend: false
  autoExecute: false
  /** What the human does next, in the existing flow, after approving. */
  humanNextStep: string
  undoPath: string
  escalatePath: string
  /** Minimised provenance: ids/counts/field names only, never raw PHI text. */
  sources: string[]
  warnings: string[]
  data: T
  audit: { action: string; metadata: Record<string, unknown> }
  generatedAt: string
  engine: 'deterministic' | 'vendor-llm'
}

export function clampConfidence(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100
}
export function confidenceBand(c: number): 'high' | 'medium' | 'low' {
  return c >= 0.8 ? 'high' : c >= 0.6 ? 'medium' : 'low'
}

const NEXT_STEPS: Record<AiOpsKind, string> = {
  'pharmacy.offer-reply': 'Pharmacist reviews/edits, then sends via the existing pharmacy-response flow. Nothing is sent by AI ops.',
  'pharmacy.stock-expiry-alerts': 'Pharmacist verifies physical stock/expiry, then acts in inventory. No stock is changed by AI ops.',
  'pharmacy.rx-ocr-assist': 'Pharmacist verifies every field against the prescription image before any dispensing decision.',
  'doctor.visit-summary': 'Doctor reviews/edits and saves/signs in the consultation record. AI ops does not file it.',
  'doctor.rx-draft': 'Doctor reviews, edits and signs the prescription in the existing Rx flow. AI ops never prescribes.',
  'lab.report-summary': 'Lab approves the wording, then shares via the existing report flow. AI ops does not send it.',
  'lab.critical-value-alert': 'Lab staff verify the result and contact the patient/doctor through existing channels immediately.',
  'delivery.route-batching': 'Delivery partner/dispatcher accepts or reorders the suggested batch manually.',
  'delivery.eta-message': 'Delivery partner reviews and sends via existing messaging. AI ops does not message the patient.',
  'support.answer': 'Patient reads the answer; anything unresolved escalates to a human support ticket with context.',
  'admin.fraud-signals': 'Admin investigates each signal manually. No account/order is blocked by AI ops.',
  'admin.licence-expiry': 'Admin chases renewal/verification manually. No licence state is changed by AI ops.',
  'admin.settlement-anomalies': 'Admin/finance reconciles manually. No payment is released or held by AI ops.',
  'admin.demand-forecast': 'Pharmacist decides ordering manually. No purchase order is placed by AI ops.',
  'patient.refill-adherence': 'Patient/pharmacist confirms before any reorder. AI ops never auto-orders.',
  'patient.price-generic': 'Pharmacist confirms any substitution and the schedule gate still applies. Never auto-substituted.',
}

export function makeDraft<T>(input: {
  kind: AiOpsKind
  confidence: number
  data: T
  sources?: string[]
  warnings?: string[]
  resourceId?: string | null
  now?: Date
}): AiOpsDraft<T> {
  const confidence = clampConfidence(input.confidence)
  return {
    kind: input.kind,
    status: 'DRAFT',
    confidence,
    confidenceBand: confidenceBand(confidence),
    needsReview: confidence < 0.6,
    requiresHumanApproval: true,
    autoSend: false,
    autoExecute: false,
    humanNextStep: NEXT_STEPS[input.kind],
    undoPath: 'POST /api/v1/ai-ops/decision {decision:"UNDO"} — marks the draft undone in the audit log; drafts have no side effects to roll back.',
    escalatePath: 'POST /api/v1/ai-ops/decision {decision:"ESCALATE"} — creates a human support ticket with minimised context + audit entry.',
    sources: (input.sources ?? []).slice(0, 20),
    warnings: (input.warnings ?? []).slice(0, 20),
    data: input.data,
    audit: {
      action: `AI_OPS_DRAFT_${input.kind.replace(/[^a-z0-9]+/gi, '_').toUpperCase()}`,
      metadata: {
        kind: input.kind,
        confidence,
        needsReview: confidence < 0.6,
        resourceId: input.resourceId ?? null,
        sourceCount: (input.sources ?? []).length,
        engine: 'deterministic',
      },
    },
    generatedAt: (input.now ?? new Date()).toISOString(),
    engine: 'deterministic',
  }
}

/** Hard guard: throws if anything tries to mark a draft auto-send/execute. */
export function assertNoAutoExecute(draft: { autoSend: unknown; autoExecute: unknown; requiresHumanApproval: unknown }): void {
  if (draft.autoSend !== false || draft.autoExecute !== false || draft.requiresHumanApproval !== true) {
    throw new Error('AI_OPS_AUTO_EXECUTE_FORBIDDEN: drafts must stay human-approved, never auto-send/auto-execute')
  }
}

const TRANSITIONS: Record<DraftStatus, Partial<Record<DraftDecision, DraftStatus>>> = {
  DRAFT: { APPROVE: 'APPROVED', REJECT: 'REJECTED', ESCALATE: 'ESCALATED', UNDO: 'UNDONE' },
  APPROVED: { UNDO: 'UNDONE', ESCALATE: 'ESCALATED' },
  ESCALATED: { UNDO: 'UNDONE' },
  REJECTED: {},
  UNDONE: {},
}

export function applyDecision(
  draft: Pick<AiOpsDraft, 'status' | 'kind'>,
  decision: DraftDecision,
): { ok: true; status: DraftStatus } | { ok: false; code: 'AI_OPS_INVALID_TRANSITION'; message: string } {
  const next = TRANSITIONS[draft.status]?.[decision]
  if (!next) {
    return { ok: false, code: 'AI_OPS_INVALID_TRANSITION', message: `Cannot ${decision} a draft in status ${draft.status}` }
  }
  return { ok: true, status: next }
}

// --- Vendor LLM gate (fail-closed) ---------------------------------------
// Deterministic drafts never leave the system, so they need no DPA.
// Any vendor enhancement that would send PHI/content to a processor needs
// ALL of: AI_OPS_LLM_ENABLED=true, AI_PROVIDER_NAME, AI_PROVIDER_DPA_CONFIRMED=true
// (same env contract as src/lib/ai-guard.ts) and a configured API key env.
// Until a vendor adapter is wired + reviewed, enhancement stays disabled
// even when env is set — callers fall back to the deterministic draft.

export interface VendorGate {
  enabled: boolean
  code: 'AI_OPS_VENDOR_NOT_CONFIGURED' | 'AI_OPS_VENDOR_ADAPTER_NOT_WIRED' | 'OK'
  message: string
  fallback: string
}

export function vendorGate(env: Record<string, string | undefined> = process.env): VendorGate {
  const fallback = 'Deterministic draft from real data is shown instead; a human reviews it.'
  if (env.AI_OPS_LLM_ENABLED !== 'true') {
    return { enabled: false, code: 'AI_OPS_VENDOR_NOT_CONFIGURED', message: 'Vendor LLM enhancement is disabled (AI_OPS_LLM_ENABLED != true).', fallback }
  }
  if (!env.AI_PROVIDER_NAME?.trim() || env.AI_PROVIDER_DPA_CONFIRMED !== 'true') {
    return { enabled: false, code: 'AI_OPS_VENDOR_NOT_CONFIGURED', message: 'AI provider name + confirmed DPA are required before any PHI leaves the system.', fallback }
  }
  if (!env.AI_PROVIDER_API_KEY?.trim()) {
    return { enabled: false, code: 'AI_OPS_VENDOR_NOT_CONFIGURED', message: 'AI provider API key is not configured.', fallback }
  }
  return { enabled: false, code: 'AI_OPS_VENDOR_ADAPTER_NOT_WIRED', message: 'Vendor env is present but no reviewed LLM adapter is wired for AI ops yet; staying fail-closed.', fallback }
}
