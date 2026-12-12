// Support ticket SLA (product-60d, worker D). Pure logic + db-injected
// escalation sweep; no DB import so unit tests stay DB-free.
//
// Priority is auto-derived from category at creation (staff can override
// via PATCH, which recomputes due times from createdAt):
//   URGENT: PRESCRIPTION (medicine access blocked), PAYMENT (money stuck)
//   HIGH:   ORDER, DELIVERY, REFUND
//   NORMAL: PHARMACY, DOCTOR, ACCOUNT
//   LOW:    (manual only — no category maps here by default)
//
// SLA windows from ticket creation (wall-clock, rural support is not
// business-hours gated yet — documented simplification):
//   URGENT first response 1h,  resolution 8h
//   HIGH   first response 4h,  resolution 24h
//   NORMAL first response 8h,  resolution 48h
//   LOW    first response 24h, resolution 120h (5d)
//
// Breach: first-response breach = no staff reply by firstResponseDueAt;
// resolution breach = not RESOLVED/CLOSED by resolutionDueAt. The
// escalation sweep (POST /api/v1/system/support-escalations, cron-secret)
// persists slaBreachedAt/escalatedAt/escalationLevel (1 = first-response,
// 2 = resolution) and notifies admins. Legacy tickets with null due
// fields get due times derived from createdAt + priority on read/sweep.

export type SupportPriority = 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW'

export const SUPPORT_PRIORITIES: SupportPriority[] = ['URGENT', 'HIGH', 'NORMAL', 'LOW']

export const CATEGORY_PRIORITY: Record<string, SupportPriority> = {
  PRESCRIPTION: 'URGENT',
  PAYMENT: 'URGENT',
  ORDER: 'HIGH',
  DELIVERY: 'HIGH',
  REFUND: 'HIGH',
  PHARMACY: 'NORMAL',
  DOCTOR: 'NORMAL',
  ACCOUNT: 'NORMAL',
}

export const SLA_WINDOWS: Record<SupportPriority, { firstResponseHours: number; resolutionHours: number }> = {
  URGENT: { firstResponseHours: 1, resolutionHours: 8 },
  HIGH: { firstResponseHours: 4, resolutionHours: 24 },
  NORMAL: { firstResponseHours: 8, resolutionHours: 48 },
  LOW: { firstResponseHours: 24, resolutionHours: 120 },
}

export function priorityForCategory(category: string): SupportPriority {
  return CATEGORY_PRIORITY[(category || '').toUpperCase()] ?? 'NORMAL'
}

export function normalizePriority(value: unknown): SupportPriority | null {
  const v = typeof value === 'string' ? value.toUpperCase() : ''
  return (SUPPORT_PRIORITIES as string[]).includes(v) ? (v as SupportPriority) : null
}

export function slaDueTimes(
  priority: SupportPriority,
  createdAt: Date | string,
): { firstResponseDueAt: Date; resolutionDueAt: Date } {
  const start = new Date(createdAt).getTime()
  const w = SLA_WINDOWS[priority]
  return {
    firstResponseDueAt: new Date(start + w.firstResponseHours * 3600_000),
    resolutionDueAt: new Date(start + w.resolutionHours * 3600_000),
  }
}

export interface SlaTicketLike {
  status: string
  priority: string
  createdAt: Date | string
  firstResponseDueAt?: Date | string | null
  resolutionDueAt?: Date | string | null
  firstRespondedAt?: Date | string | null
  resolvedAt?: Date | string | null
  slaBreachedAt?: Date | string | null
  escalatedAt?: Date | string | null
  escalationLevel?: number | null
}

export interface SlaState {
  priority: SupportPriority
  firstResponseDueAt: Date
  resolutionDueAt: Date
  firstRespondedAt: Date | null
  resolvedAt: Date | null
  /** ON_TRACK | AT_RISK (<=25% of window left) | BREACHED | MET | RESOLVED_LATE */
  firstResponseStatus: 'ON_TRACK' | 'AT_RISK' | 'BREACHED' | 'MET' | 'MET_LATE'
  resolutionStatus: 'ON_TRACK' | 'AT_RISK' | 'BREACHED' | 'MET' | 'MET_LATE'
  breached: boolean
  escalationLevel: number
  escalatedAt: Date | null
}

const toDate = (v: Date | string | null | undefined): Date | null => (v ? new Date(v) : null)
const isResolved = (status: string) => status === 'RESOLVED' || status === 'CLOSED'

function windowStatus(
  due: Date,
  doneAt: Date | null,
  createdAt: Date,
  now: Date,
): SlaState['firstResponseStatus'] {
  if (doneAt) return doneAt.getTime() <= due.getTime() ? 'MET' : 'MET_LATE'
  if (now.getTime() > due.getTime()) return 'BREACHED'
  const total = due.getTime() - createdAt.getTime()
  const left = due.getTime() - now.getTime()
  return total > 0 && left / total <= 0.25 ? 'AT_RISK' : 'ON_TRACK'
}

/** Derive the full SLA state for API/UI display. Pure. */
export function slaState(ticket: SlaTicketLike, now: Date = new Date()): SlaState {
  const priority = normalizePriority(ticket.priority) ?? 'NORMAL'
  const createdAt = new Date(ticket.createdAt)
  const derived = slaDueTimes(priority, createdAt)
  const firstResponseDueAt = toDate(ticket.firstResponseDueAt) ?? derived.firstResponseDueAt
  const resolutionDueAt = toDate(ticket.resolutionDueAt) ?? derived.resolutionDueAt
  const firstRespondedAt = toDate(ticket.firstRespondedAt)
  const resolvedAt = toDate(ticket.resolvedAt)

  const firstResponseStatus = windowStatus(firstResponseDueAt, firstRespondedAt, createdAt, now)
  // A resolved ticket with no resolvedAt (legacy) counts as met at updatedAt
  // unknown -> treat as MET rather than falsely breaching history.
  const resolutionStatus =
    isResolved(ticket.status) && !resolvedAt
      ? 'MET'
      : windowStatus(resolutionDueAt, resolvedAt, createdAt, now)

  const breached =
    firstResponseStatus === 'BREACHED' ||
    firstResponseStatus === 'MET_LATE' ||
    resolutionStatus === 'BREACHED' ||
    resolutionStatus === 'MET_LATE'

  return {
    priority,
    firstResponseDueAt,
    resolutionDueAt,
    firstRespondedAt,
    resolvedAt,
    firstResponseStatus,
    resolutionStatus,
    breached,
    escalationLevel: ticket.escalationLevel ?? 0,
    escalatedAt: toDate(ticket.escalatedAt),
  }
}

/**
 * Escalation level a ticket SHOULD be at right now:
 * 2 = resolution breached (still unresolved), 1 = first-response breached
 * (still unanswered), 0 = neither. Pure; the sweep persists increases only.
 */
export function requiredEscalationLevel(ticket: SlaTicketLike, now: Date = new Date()): 0 | 1 | 2 {
  if (isResolved(ticket.status)) return 0
  const s = slaState(ticket, now)
  if (s.resolutionStatus === 'BREACHED') return 2
  if (s.firstResponseStatus === 'BREACHED') return 1
  return 0
}

/** Attach `sla` to a ticket object for API responses (non-mutating). */
export function withSla<T extends SlaTicketLike>(ticket: T, now: Date = new Date()): T & { sla: SlaState } {
  return { ...ticket, sla: slaState(ticket, now) }
}

// ---------- Escalation sweep (db injected) ----------

export interface EscalationSweepResult {
  scanned: number
  escalated: number
  level1: number
  level2: number
  adminNotifications: number
}

/**
 * Find open tickets past an SLA deadline, raise their escalation level
 * (never lower), stamp slaBreachedAt/escalatedAt, backfill legacy due
 * fields, and notify admins. Idempotent: a ticket already at the required
 * level is skipped (no duplicate notifications).
 */
export async function runSupportEscalations(
  db: any,
  now: Date = new Date(),
  opts: { limit?: number } = {},
): Promise<EscalationSweepResult> {
  const open = await db.supportTicket.findMany({
    where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
    orderBy: { createdAt: 'asc' },
    take: opts.limit ?? 500,
  })

  const result: EscalationSweepResult = {
    scanned: open.length, escalated: 0, level1: 0, level2: 0, adminNotifications: 0,
  }
  const newlyEscalated: any[] = []

  for (const ticket of open) {
    const required = requiredEscalationLevel(ticket, now)
    if (required === 0 || required <= (ticket.escalationLevel ?? 0)) continue
    const state = slaState(ticket, now)
    await db.supportTicket.update({
      where: { id: ticket.id },
      data: {
        escalationLevel: required,
        escalatedAt: now,
        slaBreachedAt: ticket.slaBreachedAt ?? now,
        // Backfill legacy rows so admin queries can filter on due times.
        firstResponseDueAt: ticket.firstResponseDueAt ?? state.firstResponseDueAt,
        resolutionDueAt: ticket.resolutionDueAt ?? state.resolutionDueAt,
      },
    })
    result.escalated += 1
    if (required === 1) result.level1 += 1
    else result.level2 += 1
    newlyEscalated.push({ ...ticket, escalationLevel: required })
  }

  if (newlyEscalated.length) {
    const admins = await db.user.findMany({
      where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, active: true },
      select: { id: true },
    })
    const notifications = admins.flatMap((admin: any) =>
      newlyEscalated.map((t: any) => ({
        userId: admin.id,
        type: 'SUPPORT_SLA_ESCALATED',
        title: `Support SLA breached (${t.priority})`,
        message: `Ticket "${t.subject}" (${t.category}) breached its ${
          t.escalationLevel >= 2 ? 'resolution' : 'first-response'
        } SLA and was escalated to level ${t.escalationLevel}.`,
        data: JSON.stringify({ ticketId: t.id, escalationLevel: t.escalationLevel }),
      })),
    )
    if (notifications.length) {
      await db.notification.createMany({ data: notifications })
      result.adminNotifications = notifications.length
    }
    await db.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SYSTEM',
        action: 'SUPPORT_SLA_ESCALATIONS',
        resourceType: 'SupportTicket',
        resourceId: null,
        metadata: JSON.stringify({
          escalated: result.escalated,
          level1: result.level1,
          level2: result.level2,
          ticketIds: newlyEscalated.map((t: any) => t.id),
        }),
      },
    })
  }

  return result
}
