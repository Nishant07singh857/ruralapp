// Server-side AI-ops plumbing: audit writes, PHI-consent + DPA gate,
// human escalation. Reuses AuditLog / SupportTicket / Notification —
// no schema change (see docs/AI_OPS.md for the schema-needs list).
import { vendorGate, type AiOpsDraft, type AiOpsKind, type DraftDecision } from './core'
import { checkConsent } from '@/lib/consent'
import { normalizePriority, priorityForCategory, slaDueTimes } from '@/lib/support-sla'

export interface AiOpsDb {
  auditLog: { create(args: unknown): Promise<unknown> }
  supportTicket: { create(args: unknown): Promise<{ id: string }> }
  notification: { create(args: unknown): Promise<unknown> }
  user: { findMany(args: unknown): Promise<Array<{ id: string }>> }
}

/** Minimised audit metadata: kind/confidence/counts only, never draft text. */
export function auditEntryForDraft(draft: AiOpsDraft, actor: { userId: string; role: string }) {
  return {
    actorId: actor.userId,
    actorRole: actor.role,
    action: draft.audit.action,
    resourceType: 'AiOpsDraft',
    resourceId: (draft.audit.metadata.resourceId as string | null) ?? null,
    metadata: JSON.stringify(draft.audit.metadata),
  }
}

export async function writeDraftAudit(db: AiOpsDb, draft: AiOpsDraft, actor: { userId: string; role: string }): Promise<boolean> {
  try {
    await db.auditLog.create({ data: auditEntryForDraft(draft, actor) })
    return true
  } catch {
    return false // draft still returned; caller surfaces auditWritten:false
  }
}

export async function writeDecisionAudit(
  db: AiOpsDb,
  input: { kind: AiOpsKind; decision: DraftDecision; resourceId?: string | null; actor: { userId: string; role: string }; ticketId?: string | null },
): Promise<boolean> {
  try {
    await db.auditLog.create({
      data: {
        actorId: input.actor.userId,
        actorRole: input.actor.role,
        action: `AI_OPS_DECISION_${input.decision}`,
        resourceType: 'AiOpsDraft',
        resourceId: input.resourceId ?? null,
        metadata: JSON.stringify({ kind: input.kind, decision: input.decision, ticketId: input.ticketId ?? null, autoExecute: false }),
      },
    })
    return true
  } catch {
    return false
  }
}

export type AiOpsGateResult =
  | { ok: true; engine: 'deterministic' }
  | { ok: false; status: number; code: string; message: string; fallback: string }

/**
 * PHI consent + DPA gate.
 * - Deterministic drafts: data never leaves the system, no vendor, no DPA
 *   needed; staff-care / own-data basis documented per kind in AI_OPS.md.
 * - Vendor enhancement requested: fail-closed unless vendorGate passes
 *   (env + DPA) AND, when patient PHI is involved, the patient has an
 *   active AI_PROCESSING consent (same check as src/lib/ai-guard.ts).
 */
export async function aiOpsGate(input: {
  vendorRequested?: boolean
  patientId?: string | null
  env?: Record<string, string | undefined>
}): Promise<AiOpsGateResult> {
  if (!input.vendorRequested) return { ok: true, engine: 'deterministic' }
  const gate = vendorGate(input.env)
  if (!gate.enabled) {
    return { ok: false, status: 503, code: gate.code, message: gate.message, fallback: gate.fallback }
  }
  if (input.patientId) {
    const consent = await checkConsent(input.patientId, 'AI_PROCESSING')
    if (!consent.allowed) {
      return {
        ok: false, status: 403, code: 'AI_CONSENT_REQUIRED',
        message: 'Patient consent for AI processing is required before vendor processing.',
        fallback: 'Use the deterministic draft, or ask the patient to allow AI processing in Privacy & Consents.',
      }
    }
  }
  return { ok: true, engine: 'deterministic' }
}

/** Escalate to a human: SupportTicket for the actor + admin notification +
 *  audit. Context is minimised by the caller (no free-text PHI). */
export async function escalateToHuman(
  db: AiOpsDb,
  input: {
    actor: { userId: string; role: string }
    kind: AiOpsKind
    category?: string
    priority?: string
    subject: string
    contextSummary: string
    orderId?: string | null
  },
): Promise<{ ticketId: string }> {
  const category = input.category ?? 'ORDER'
  const priority = normalizePriority(input.priority) ?? priorityForCategory(category)
  const due = slaDueTimes(priority, new Date())
  const ticket = await db.supportTicket.create({
    data: {
      userId: input.actor.userId,
      category,
      subject: input.subject.slice(0, 200),
      description: `AI ops escalation (${input.kind}). ${input.contextSummary}`.slice(0, 1000),
      status: 'OPEN',
      priority,
      orderId: input.orderId ?? null,
      firstResponseDueAt: due.firstResponseDueAt,
      resolutionDueAt: due.resolutionDueAt,
      escalatedAt: new Date(),
      escalationLevel: 1,
    },
  })
  try {
    const admins = await db.user.findMany({ where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, active: true }, select: { id: true }, take: 10 })
    for (const admin of admins) {
      await db.notification.create({
        data: {
          userId: admin.id,
          type: 'AI_OPS_ESCALATION',
          title: 'AI ops escalation needs a human',
          message: input.subject.slice(0, 200),
          data: JSON.stringify({ ticketId: ticket.id, kind: input.kind }),
        },
      })
    }
  } catch { /* notification is best-effort; ticket is the record */ }
  return { ticketId: ticket.id }
}
