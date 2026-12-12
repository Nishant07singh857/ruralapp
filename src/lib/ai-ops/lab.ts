// Lab copilot drafts. Plain-language summary restates supplied values vs
// supplied reference ranges only — no interpretation, no diagnosis, no
// invented thresholds. Critical = lab-supplied flag or lab-supplied
// critical limits. Lab approves before anything reaches the patient.
import { makeDraft, normalizeAiOpsLang, type AiOpsDraft, type AiOpsLang } from './core'

export interface LabResultValue {
  name: string
  value: number | string
  unit?: string | null
  refLow?: number | null
  refHigh?: number | null
  criticalLow?: number | null
  criticalHigh?: number | null
  flag?: string | null // lab-supplied: NORMAL | HIGH | LOW | CRITICAL ...
}

const T: Record<AiOpsLang, Record<string, string>> = {
  en: { intro: 'Your {test} report is ready. Values below are exactly as measured by the lab.', inRange: 'within the reference range printed on the report', above: 'above the reference range printed on the report', below: 'below the reference range printed on the report', noRange: 'reference range not printed — ask the lab/doctor', disclaimer: 'This summary only restates the report. It is not a diagnosis. Please discuss the report with your doctor.', critical: 'One or more values are marked critical by the lab. Please contact the lab/doctor immediately.' },
  hi: { intro: 'Aapki {test} report taiyaar hai. Neeche ke values lab dwara naape gaye bilkul wahi hain.', inRange: 'report par chhapi reference range ke andar hai', above: 'report par chhapi reference range se zyada hai', below: 'report par chhapi reference range se kam hai', noRange: 'reference range chhapi nahi hai — lab/doctor se poochhein', disclaimer: 'Yeh summary sirf report ko dohrati hai. Yeh koi diagnosis nahi hai. Report par apne doctor se baat karein.', critical: 'Ek ya zyada values lab ne critical mark ki hain. Turant lab/doctor se sampark karein.' },
  mr: { intro: 'Tumchi {test} report tayar aahe. Khalil values lab ne mojalelya barobar tyach aahet.', inRange: 'report var chhaplelya reference range madhe aahe', above: 'report var chhaplelya reference range peksha jast aahe', below: 'report var chhaplelya reference range peksha kami aahe', noRange: 'reference range chhapleli nahi — lab/doctor la vichara', disclaimer: 'Ha summary fakt report punha sangto. Ha diagnosis nahi. Report baddal tumchya doctor shi bola.', critical: 'Ek kinva adhik values lab ne critical mark kelya aahet. Tabadtob lab/doctor shi sampark sadha.' },
  bn: { intro: 'Apnar {test} report prostut. Nicher value gulo lab er mapa thik sei value.', inRange: 'report e chhapa reference range er modhye ache', above: 'report e chhapa reference range er cheye beshi', below: 'report e chhapa reference range er cheye kom', noRange: 'reference range chhapa nei — lab/doctor ke jiggesh korun', disclaimer: 'Ei summary shudhu report tai abar bole. Eta kono diagnosis noy. Report niye apnar doctor er songe kotha bolun.', critical: 'Ek ba ekadhik value lab critical mark koreche. Turonto lab/doctor er songe jogajog korun.' },
  ta: { intro: 'Ungal {test} report thayar. Keezhe ulla values lab alandha adhe values.', inRange: 'report-il achidappatta reference range-kkul ulladhu', above: 'report-il achidappatta reference range-ai vida adhigam', below: 'report-il achidappatta reference range-ai vida kuraivu', noRange: 'reference range achidappadavillai — lab/doctor-idam kelungal', disclaimer: 'Indha summary report-ai meendum solgiradhu mattume. Idhu diagnosis alla. Report patri ungal doctor-idam pesungal.', critical: 'Ondru alladhu adhigamana values lab critical endru kurithulladhu. Udane lab/doctor-ai thodarbu kollungal.' },
}

export function isCriticalValue(v: LabResultValue): boolean {
  if (String(v.flag ?? '').toUpperCase().includes('CRITICAL')) return true
  const n = typeof v.value === 'number' ? v.value : Number(v.value)
  if (!Number.isFinite(n)) return false
  if (v.criticalHigh != null && n >= v.criticalHigh) return true
  if (v.criticalLow != null && n <= v.criticalLow) return true
  return false
}

function rangeState(v: LabResultValue): 'in' | 'above' | 'below' | 'unknown' {
  const n = typeof v.value === 'number' ? v.value : Number(v.value)
  if (!Number.isFinite(n) || (v.refLow == null && v.refHigh == null)) return 'unknown'
  if (v.refHigh != null && n > v.refHigh) return 'above'
  if (v.refLow != null && n < v.refLow) return 'below'
  return 'in'
}

export function labReportSummaryDraft(
  input: { labOrderId?: string; testName: string; values: LabResultValue[]; language?: string },
  now = new Date(),
): AiOpsDraft {
  const lang = normalizeAiOpsLang(input.language)
  const t = T[lang]
  const critical = input.values.filter(isCriticalValue)
  const lines = input.values.map((v) => {
    const state = rangeState(v)
    const range = v.refLow != null || v.refHigh != null ? ` (ref ${v.refLow ?? '–'}–${v.refHigh ?? '–'}${v.unit ? ' ' + v.unit : ''})` : ''
    return `${v.name}: ${v.value}${v.unit ? ' ' + v.unit : ''}${range} — ${state === 'in' ? t.inRange : state === 'above' ? t.above : state === 'below' ? t.below : t.noRange}.`
  })
  const withRange = input.values.filter((v) => rangeState(v) !== 'unknown').length
  const warnings = ['Lab must approve wording before sharing. No diagnosis is made.']
  if (critical.length) warnings.push('Critical value present — use the critical-value alert path, do not rely on this summary alone.')
  if (!input.values.length) warnings.push('No result values supplied — summary cannot restate a report.')
  return makeDraft({
    kind: 'lab.report-summary',
    confidence: input.values.length ? 0.55 + 0.4 * (withRange / input.values.length) : 0.3,
    resourceId: input.labOrderId ?? null,
    sources: ['lab-supplied-values', `language:${lang}`],
    warnings,
    now,
    data: {
      language: lang,
      draftText: [t.intro.replace('{test}', input.testName), ...lines, ...(critical.length ? [t.critical] : []), t.disclaimer].join('\n'),
      criticalCount: critical.length,
      labMustApprove: true,
    },
  })
}

export function criticalValueAlertDraft(
  input: { labOrderId?: string; testName: string; values: LabResultValue[]; language?: string },
  now = new Date(),
): AiOpsDraft {
  const lang = normalizeAiOpsLang(input.language)
  const critical = input.values.filter(isCriticalValue)
  return makeDraft({
    kind: 'lab.critical-value-alert',
    confidence: critical.length ? 0.95 : 0.85,
    resourceId: input.labOrderId ?? null,
    sources: ['lab-supplied-flags-and-limits'],
    warnings: critical.length
      ? ['Lab staff verify the result (repeat/QC per lab protocol) and contact patient/doctor immediately through existing channels.']
      : ['No critical value by lab flag/limits. Thresholds are never invented by AI ops.'],
    now,
    data: {
      hasCritical: critical.length > 0,
      criticalValues: critical.map((v) => ({ name: v.name, value: v.value, unit: v.unit ?? null, flag: v.flag ?? null })),
      draftAlertText: critical.length
        ? `${T[lang].critical} (${input.testName}: ${critical.map((v) => `${v.name}=${v.value}${v.unit ? ' ' + v.unit : ''}`).join(', ')})`
        : null,
      severity: critical.length ? 'critical' : 'none',
      labMustApprove: true,
    },
  })
}
