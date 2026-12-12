// Refill reminders for chronic medicines (product-60d, worker D).
// Pure schedule math + db-injected sync/reminder sweep; no DB import.
//
// Derivation: from DELIVERED orders (latest delivery per medicine) joined
// with prescription-item duration/frequency when the order carries a
// prescription. Days supply resolution order:
//   1. PrescriptionItem.duration parsed ("30 days", "1 month", "2 weeks")
//   2. quantity / doses-per-day from PrescriptionItem.frequency
//      ("1-0-1" = 2/day, "BD"/"twice daily" = 2, "OD" = 1, "TDS" = 3)
//   3. DEFAULT_DAYS_SUPPLY = 30
// Clamped to [3, 365]. nextDueAt = lastDeliveredAt + daysSupply.
// Reminders fire REMINDER_LEAD_DAYS (3) before nextDueAt, once per cycle.
//
// Chronic filter (do not nag for a 5-day antibiotic course): a medicine
// qualifies when its category is a chronic category, OR days supply >= 28,
// OR the patient has ordered it in >= 2 delivered orders.
//
// Reorder (POST /api/v1/refills/[id]/reorder): order-create logic is not a
// callable lib (it lives in the /orders/create route handler), so reorder
// creates anonymized medicine-request(s) broadcast to nearby pharmacies
// instead of fabricating an order. Schedule gate is re-checked first
// (Schedule X refused; H/H1 without verified Rx flagged gatePending) and
// last-pharmacy stock is checked and reported, never assumed.

import { isMessagingConfigured, sendWhatsApp } from '@/lib/messaging'

export const DEFAULT_DAYS_SUPPLY = 30
export const REMINDER_LEAD_DAYS = 3
export const MIN_DAYS_SUPPLY = 3
export const MAX_DAYS_SUPPLY = 365

export const CHRONIC_CATEGORIES = [
  'antidiabetic', 'antihypertensive', 'antiplatelet', 'statin',
  'thyroid', 'antiepileptic', 'antiasthmatic', 'antidepressant',
  'antipsychotic', 'antiparkinsonian', 'immunosuppressant', 'cardiac',
  'diabetes', 'hypertension', 'cholesterol', 'asthma', 'epilepsy',
]

const clampDays = (n: number) => Math.min(MAX_DAYS_SUPPLY, Math.max(MIN_DAYS_SUPPLY, Math.round(n)))

/** Parse "30 days" / "1 month" / "2 weeks" / "15 din" / bare "30". */
export function parseDurationDays(duration: string | null | undefined): number | null {
  if (!duration) return null
  const s = duration.toString().trim().toLowerCase()
  const m = s.match(/(\d+(?:\.\d+)?)\s*(day|days|din|week|weeks|hafta|month|months|mahina|mahine)?/)
  if (!m) return null
  const n = parseFloat(m[1])
  if (!Number.isFinite(n) || n <= 0) return null
  const unit = m[2] || 'days'
  if (unit.startsWith('week') || unit === 'hafta') return clampDays(n * 7)
  if (unit.startsWith('month') || unit.startsWith('mahin')) return clampDays(n * 30)
  return clampDays(n)
}

/** Doses per day from frequency text: "1-0-1", "BD", "twice daily", "OD"... */
export function dosesPerDay(frequency: string | null | undefined): number | null {
  if (!frequency) return null
  const s = frequency.toString().trim().toLowerCase()
  const pattern = s.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?$/)
  if (pattern) {
    const total = pattern.slice(1).reduce((sum, v) => sum + (v ? parseFloat(v) : 0), 0)
    return total > 0 ? total : null
  }
  if (/\b(qid|four times|4 times)\b/.test(s)) return 4
  if (/\b(tds|tid|thrice|three times|3 times)\b/.test(s)) return 3
  if (/\b(bd|bid|twice|2 times|subah.*shaam|morning.*evening)\b/.test(s)) return 2
  if (/\b(od|qd|once|daily|1 time|roz)\b/.test(s)) return 1
  const times = s.match(/(\d+)\s*(?:times|x)\s*(?:a\s*)?day/)
  if (times) return parseInt(times[1], 10) || null
  return null
}

export function resolveDaysSupply(input: {
  duration?: string | null
  frequency?: string | null
  quantity?: number | null
}): number {
  const fromDuration = parseDurationDays(input.duration)
  if (fromDuration) return fromDuration
  const perDay = dosesPerDay(input.frequency)
  if (perDay && input.quantity && input.quantity > 0) {
    return clampDays(input.quantity / perDay)
  }
  return DEFAULT_DAYS_SUPPLY
}

export function computeNextDueAt(lastDeliveredAt: Date | string, daysSupply: number): Date {
  return new Date(new Date(lastDeliveredAt).getTime() + clampDays(daysSupply) * 86400_000)
}

export function reminderWindowStart(nextDueAt: Date | string, leadDays: number = REMINDER_LEAD_DAYS): Date {
  return new Date(new Date(nextDueAt).getTime() - leadDays * 86400_000)
}

export interface RefillScheduleLike {
  status: string
  nextDueAt: Date | string
  lastRemindedAt?: Date | string | null
  snoozedUntil?: Date | string | null
}

/** Due for a reminder now? Once per cycle, snooze respected. Pure. */
export function isRefillReminderDue(schedule: RefillScheduleLike, now: Date = new Date()): boolean {
  if (schedule.status !== 'ACTIVE') return false
  if (schedule.snoozedUntil && new Date(schedule.snoozedUntil).getTime() > now.getTime()) return false
  const windowStart = reminderWindowStart(schedule.nextDueAt)
  if (now.getTime() < windowStart.getTime()) return false
  // Already reminded in this cycle (at/after window start) -> not again.
  if (schedule.lastRemindedAt && new Date(schedule.lastRemindedAt).getTime() >= windowStart.getTime()) {
    return false
  }
  return true
}

export function isChronicCandidate(input: {
  category?: string | null
  daysSupply: number
  deliveredOrderCount: number
}): boolean {
  const cat = (input.category || '').trim().toLowerCase()
  if (cat && CHRONIC_CATEGORIES.some((c) => cat.includes(c))) return true
  if (input.daysSupply >= 28) return true
  return input.deliveredOrderCount >= 2
}

// ---------- Derivation (pure transform over delivered orders) ----------

export interface DeliveredOrderLike {
  id: string
  pharmacyId: string
  prescriptionId?: string | null
  updatedAt: Date | string // delivery time proxy (status flip to DELIVERED)
  items: Array<{
    medicineId?: string | null
    medicineName: string
    quantity: number
    medicine?: { category?: string | null } | null
  }>
  prescriptionItems?: Array<{
    medicineName: string
    duration?: string | null
    frequency?: string | null
    quantity?: number | null
  }>
}

export interface DerivedRefill {
  medicineId: string | null
  medicineName: string
  quantity: number
  pharmacyId: string
  prescriptionId: string | null
  sourceOrderId: string
  daysSupply: number
  lastDeliveredAt: Date
  nextDueAt: Date
}

/**
 * Latest delivered order per medicine -> refill schedule inputs, chronic
 * filter applied. Pure: caller supplies orders (any order; sorted here).
 */
export function deriveRefillsFromOrders(orders: DeliveredOrderLike[]): DerivedRefill[] {
  const sorted = [...(orders || [])].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  )
  const counts = new Map<string, number>()
  for (const order of sorted) {
    for (const item of order.items || []) {
      const key = item.medicineName.trim().toLowerCase()
      counts.set(key, (counts.get(key) || 0) + 1)
    }
  }

  const seen = new Set<string>()
  const out: DerivedRefill[] = []
  for (const order of sorted) {
    for (const item of order.items || []) {
      const name = item.medicineName.trim()
      const key = name.toLowerCase()
      if (!name || seen.has(key)) continue
      seen.add(key)
      const rxItem = (order.prescriptionItems || []).find(
        (p) => p.medicineName.trim().toLowerCase() === key,
      )
      const daysSupply = resolveDaysSupply({
        duration: rxItem?.duration,
        frequency: rxItem?.frequency,
        quantity: rxItem?.quantity ?? item.quantity,
      })
      if (
        !isChronicCandidate({
          category: item.medicine?.category,
          daysSupply,
          deliveredOrderCount: counts.get(key) || 1,
        })
      ) {
        continue
      }
      const lastDeliveredAt = new Date(order.updatedAt)
      out.push({
        medicineId: item.medicineId ?? null,
        medicineName: name,
        quantity: item.quantity || 1,
        pharmacyId: order.pharmacyId,
        prescriptionId: order.prescriptionId ?? null,
        sourceOrderId: order.id,
        daysSupply,
        lastDeliveredAt,
        nextDueAt: computeNextDueAt(lastDeliveredAt, daysSupply),
      })
    }
  }
  return out
}

// ---------- Sync + reminder sweep (db injected) ----------

/**
 * (Re)derive one patient's refill schedules from delivered orders and
 * upsert. Existing PAUSED/CANCELLED schedules are left untouched (patient
 * choice wins); ACTIVE ones refresh to the newest delivery.
 */
export async function syncRefillSchedules(db: any, patientId: string): Promise<{ derived: number; upserted: number }> {
  const orders = await db.order.findMany({
    where: { patientId, status: 'DELIVERED' },
    orderBy: { updatedAt: 'desc' },
    take: 100,
    include: { items: { include: { medicine: { select: { category: true } } } } },
  })

  // Attach prescription items for orders that carry a prescription.
  const prescriptionIds = [...new Set(orders.map((o: any) => o.prescriptionId).filter(Boolean))]
  const rxItems = prescriptionIds.length
    ? await db.prescriptionItem.findMany({ where: { prescriptionId: { in: prescriptionIds } } })
    : []
  const byPrescription = new Map<string, any[]>()
  for (const item of rxItems) {
    const list = byPrescription.get(item.prescriptionId) || []
    list.push(item)
    byPrescription.set(item.prescriptionId, list)
  }
  const enriched = orders.map((o: any) => ({
    ...o,
    prescriptionItems: o.prescriptionId ? byPrescription.get(o.prescriptionId) || [] : [],
  }))

  const derived = deriveRefillsFromOrders(enriched)
  let upserted = 0
  for (const d of derived) {
    const existing = await db.refillSchedule.findUnique({
      where: { patientId_medicineName: { patientId, medicineName: d.medicineName } },
      select: { id: true, status: true },
    })
    if (existing && existing.status !== 'ACTIVE') continue
    await db.refillSchedule.upsert({
      where: { patientId_medicineName: { patientId, medicineName: d.medicineName } },
      create: { patientId, ...d, status: 'ACTIVE' },
      update: {
        medicineId: d.medicineId,
        quantity: d.quantity,
        pharmacyId: d.pharmacyId,
        prescriptionId: d.prescriptionId,
        sourceOrderId: d.sourceOrderId,
        daysSupply: d.daysSupply,
        lastDeliveredAt: d.lastDeliveredAt,
        nextDueAt: d.nextDueAt,
      },
    })
    upserted += 1
  }
  return { derived: derived.length, upserted }
}

export interface RefillReminderResult {
  scanned: number
  reminded: number
  notificationsCreated: number
  messaging: { attempted: number; sent: number; failed: number; configured: boolean }
}

/**
 * Reminder sweep: ACTIVE schedules inside the lead window (and not yet
 * reminded this cycle / snoozed) get an in-app notification + WhatsApp
 * rail attempt (env-gated fail-closed; template `refill_reminder` must be
 * approved / WHATSAPP_TEMPLATE_REFILL_REMINDER). Stamps lastRemindedAt so
 * the next cron tick does not re-notify.
 */
export async function runRefillReminders(
  db: any,
  now: Date = new Date(),
  opts: { limit?: number } = {},
): Promise<RefillReminderResult> {
  const horizon = new Date(now.getTime() + REMINDER_LEAD_DAYS * 86400_000)
  const candidates = await db.refillSchedule.findMany({
    where: { status: 'ACTIVE', nextDueAt: { lte: horizon } },
    orderBy: { nextDueAt: 'asc' },
    take: opts.limit ?? 500,
    include: { patient: { include: { user: { select: { id: true, phone: true, preferredLanguage: true } } } } },
  })
  const due = candidates.filter((s: any) => isRefillReminderDue(s, now))

  const result: RefillReminderResult = {
    scanned: candidates.length,
    reminded: 0,
    notificationsCreated: 0,
    messaging: { attempted: 0, sent: 0, failed: 0, configured: isMessagingConfigured().whatsapp },
  }

  for (const schedule of due) {
    const user = schedule.patient?.user
    if (!user?.id) continue
    const dueLabel = new Date(schedule.nextDueAt).toLocaleDateString('en-IN')
    await db.notification.create({
      data: {
        userId: user.id,
        type: 'REFILL_REMINDER',
        title: 'Refill reminder / दवाई फिर से मंगाएं',
        message: `Your ${schedule.medicineName} refill is due around ${dueLabel}. Tap Refills to reorder in one tap.`,
        data: JSON.stringify({ refillScheduleId: schedule.id, medicineName: schedule.medicineName, nextDueAt: schedule.nextDueAt }),
      },
    })
    result.notificationsCreated += 1

    if (result.messaging.configured && user.phone) {
      result.messaging.attempted += 1
      try {
        await sendWhatsApp({
          to: user.phone,
          template: 'refill_reminder',
          vars: { medicineName: schedule.medicineName, dueDate: dueLabel },
          lang: user.preferredLanguage,
        })
        result.messaging.sent += 1
      } catch {
        result.messaging.failed += 1 // never claim sent
      }
    }

    await db.refillSchedule.update({
      where: { id: schedule.id },
      data: { lastRemindedAt: now, reminderCount: { increment: 1 } },
    })
    result.reminded += 1
  }

  if (result.reminded) {
    await db.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SYSTEM',
        action: 'REFILL_REMINDERS_SENT',
        resourceType: 'RefillSchedule',
        resourceId: null,
        metadata: JSON.stringify({
          reminded: result.reminded,
          messaging: result.messaging,
          scheduleIds: due.map((s: any) => s.id),
        }),
      },
    })
  }
  return result
}
