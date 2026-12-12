// Doctor copilot drafts. The doctor signs everything; AI ops never
// diagnoses and never prescribes. Drafts only structure what the doctor
// supplied — empty clinical fields stay "[doctor to fill]".
import { makeDraft, type AiOpsDraft } from './core'

export interface VisitSummaryInput {
  appointmentId?: string
  reason?: string | null
  doctorNotes?: string | null
  /** Doctor-entered only. Never inferred. */
  diagnosis?: string | null
  advice?: string | null
  followUp?: string | null
  vitals?: Record<string, string | number> | null
}

export function visitSummaryDraft(input: VisitSummaryInput, now = new Date()): AiOpsDraft {
  const fill = '[doctor to fill]'
  const sections = {
    reasonForVisit: input.reason?.trim() || fill,
    notes: input.doctorNotes?.trim() || fill,
    vitals: input.vitals && Object.keys(input.vitals).length ? input.vitals : fill,
    diagnosis: input.diagnosis?.trim() || fill,
    advice: input.advice?.trim() || fill,
    followUp: input.followUp?.trim() || fill,
  }
  const filled = [input.reason, input.doctorNotes, input.diagnosis, input.advice, input.followUp].filter((v) => v?.trim()).length
  const warnings: string[] = []
  if (!input.diagnosis?.trim()) warnings.push('Diagnosis left blank — AI ops does not infer a diagnosis.')
  if (filled === 0) warnings.push('No doctor input supplied; this is an empty template.')
  const text = [
    `Reason for visit: ${sections.reasonForVisit}`,
    `Notes: ${sections.notes}`,
    `Vitals: ${typeof sections.vitals === 'string' ? sections.vitals : Object.entries(sections.vitals).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    `Diagnosis (doctor-entered): ${sections.diagnosis}`,
    `Advice: ${sections.advice}`,
    `Follow-up: ${sections.followUp}`,
  ].join('\n')
  return makeDraft({
    kind: 'doctor.visit-summary',
    confidence: 0.35 + 0.12 * filled,
    resourceId: input.appointmentId ?? null,
    sources: ['doctor-supplied-fields'],
    warnings,
    now,
    data: { sections, draftText: text, doctorMustSign: true },
  })
}

export interface RxDraftItem {
  medicineName: string
  strength?: string | null
  dosage?: string | null
  frequency?: string | null
  duration?: string | null
  quantity?: number | null
  instructions?: string | null
}

/** Formats doctor-chosen items only. With no items it returns a blank
 *  template — it never suggests a medicine, dose, or duration. */
export function rxDraft(input: { appointmentId?: string; items?: RxDraftItem[]; diagnosis?: string | null }, now = new Date()): AiOpsDraft {
  const items = (input.items ?? []).filter((i) => i.medicineName?.trim())
  const warnings: string[] = ['Doctor must review and sign; AI ops does not prescribe.']
  if (!items.length) warnings.push('No doctor-chosen medicines supplied — blank template only, no suggestion made.')
  const checked = items.map((i) => {
    const missing = (['strength', 'dosage', 'frequency', 'duration'] as const).filter((k) => !i[k]?.trim())
    if (missing.length) warnings.push(`${i.medicineName}: missing ${missing.join(', ')} — doctor to complete.`)
    return { ...i, missingFields: missing }
  })
  const complete = checked.filter((i) => i.missingFields.length === 0).length
  return makeDraft({
    kind: 'doctor.rx-draft',
    confidence: items.length ? 0.5 + 0.45 * (complete / items.length) : 0.3,
    resourceId: input.appointmentId ?? null,
    sources: ['doctor-chosen-items'],
    warnings,
    now,
    data: {
      diagnosis: input.diagnosis?.trim() || '[doctor to fill]',
      items: checked,
      signed: false,
      doctorMustSign: true,
      autoPrescribe: false,
    },
  })
}
