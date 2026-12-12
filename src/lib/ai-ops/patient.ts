// Patient-facing suggestions reusing existing libs: refill schedule math
// (src/lib/refill.ts) and generic substitutes (src/lib/generic-substitutes.ts).
// Never auto-orders, never auto-substitutes.
import { makeDraft, normalizeAiOpsLang, type AiOpsDraft } from './core'
import { isRefillReminderDue, REMINDER_LEAD_DAYS } from '@/lib/refill'
import { findSubstitutes, type SubstitutableMedicine } from '@/lib/generic-substitutes'

export interface RefillRow {
  id?: string
  medicineName: string
  quantity?: number
  nextDueAt: string | Date
  status?: string
  daysSupply?: number
  reminderCount?: number
}

export function refillAdherenceDraft(rows: RefillRow[], opts: { language?: string } = {}, now = new Date()): AiOpsDraft {
  const lang = normalizeAiOpsLang(opts.language)
  const suggestions = rows
    .filter((r) => (r.status ?? 'ACTIVE') === 'ACTIVE')
    .map((r) => {
      const due = new Date(r.nextDueAt)
      const daysUntilDue = Math.ceil((due.getTime() - now.getTime()) / 86400000)
      const reminderDue = isRefillReminderDue(
        { nextDueAt: due, status: r.status ?? 'ACTIVE', lastRemindedAt: null, snoozedUntil: null },
        now,
      )
      return {
        refillId: r.id ?? null,
        medicineName: r.medicineName,
        quantity: r.quantity ?? 1,
        nextDueAt: due.toISOString(),
        daysUntilDue,
        state: daysUntilDue < 0 ? 'OVERDUE' : reminderDue || daysUntilDue <= REMINDER_LEAD_DAYS ? 'DUE_SOON' : 'ON_TRACK',
        draftReminder:
          lang === 'hi'
            ? `Namaste, aapki ${r.medicineName} ${daysUntilDue < 0 ? 'khatm ho chuki hogi' : `lagbhag ${daysUntilDue} din me khatm hogi`}. Refill ke liye app me confirm karein — bina aapke confirm kiye order nahi hoga.`
            : `Namaste, your ${r.medicineName} ${daysUntilDue < 0 ? 'may have run out' : `runs out in about ${daysUntilDue} days`}. Please confirm in the app to refill — nothing is ordered without your confirmation.`,
      }
    })
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue)
  return makeDraft({
    kind: 'patient.refill-adherence',
    confidence: rows.length ? 0.85 : 0.4,
    sources: [`refill-schedules:${rows.length}`],
    warnings: ['Reminder draft only — patient/pharmacist confirms before any reorder; schedule gate re-checked at order time.'],
    now,
    data: { suggestions, dueCount: suggestions.filter((s) => s.state !== 'ON_TRACK').length, autoOrder: false },
  })
}

export function priceGenericDraft(
  input: { source: SubstitutableMedicine; candidates: SubstitutableMedicine[]; language?: string },
  now = new Date(),
): AiOpsDraft {
  const result = findSubstitutes(input.source, input.candidates, { limit: 5, relatedLimit: 3 })
  const cheapest = result.substitutes[0] ?? null
  const warnings = [input.language === 'hi' ? result.disclaimerHi : result.disclaimerEn]
  if (result.scheduleXBlocked) warnings.push('Schedule X — no substitutes offered, never sold online.')
  if (result.insufficientCatalogueData) warnings.push('Catalogue data incomplete — equivalence cannot be proven, so none is claimed.')
  return makeDraft({
    kind: 'patient.price-generic',
    confidence: result.scheduleXBlocked || result.insufficientCatalogueData ? 0.9 : cheapest ? 0.85 : 0.6,
    resourceId: input.source.id,
    sources: ['medicine-catalogue', `candidates:${input.candidates.length}`],
    warnings,
    now,
    data: {
      source: result.source,
      substitutes: result.substitutes,
      relatedNotEquivalent: result.relatedNotEquivalent,
      cheapestSavingsPaise: cheapest?.savingsPaise ?? null,
      pharmacistMustConfirm: true,
      neverAutoSubstitute: true,
    },
  })
}
