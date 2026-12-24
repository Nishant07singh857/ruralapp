'use client'

// AI Ops copilot panel. Drafts only: confidence + warnings shown,
// human approves/rejects/escalates/undoes. Nothing is auto-sent or
// auto-executed — approval records the decision, the human then acts
// in the existing flow. All chrome copy is i18n (aiOps.* en/hi,
// re-audit 2B); the lab actions take structured values through a
// form, never raw JSON, and the draft renders as readable sections,
// never a JSON dump.
import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Sparkles, ShieldCheck, AlertTriangle, Plus, X } from 'lucide-react'
import { api } from '@/lib/api-client'
import { useAppStore } from '@/store/app-store'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { friendlyError } from '@/lib/friendly-error'

type Variant = 'pharmacy' | 'doctor' | 'lab' | 'delivery' | 'admin' | 'support'

interface Draft {
  kind: string
  status: string
  confidence: number
  confidenceBand: string
  needsReview: boolean
  humanNextStep: string
  warnings: string[]
  data: Record<string, unknown>
}

interface LabValue {
  name: string
  value: string
  unit: string
  refLow: string
  refHigh: string
  flag: string
}

const ACTIONS: Record<Variant, Array<{ labelKey: string; kind: string; input?: 'text' | 'lab'; hintKey?: string }>> = {
  pharmacy: [
    { labelKey: 'aiOps.action.stockExpiry', kind: 'pharmacy.stock-expiry-alerts' },
    { labelKey: 'aiOps.action.demandForecast', kind: 'admin.demand-forecast' },
    { labelKey: 'aiOps.action.offerReply', kind: 'pharmacy.offer-reply', input: 'text', hintKey: 'aiOps.hint.medicineName' },
  ],
  doctor: [
    { labelKey: 'aiOps.action.visitSummary', kind: 'doctor.visit-summary', input: 'text', hintKey: 'aiOps.hint.doctorNotes' },
    { labelKey: 'aiOps.action.rxDraft', kind: 'doctor.rx-draft', input: 'text', hintKey: 'aiOps.hint.rxItems' },
  ],
  lab: [
    { labelKey: 'aiOps.action.reportSummary', kind: 'lab.report-summary', input: 'lab' },
    { labelKey: 'aiOps.action.criticalCheck', kind: 'lab.critical-value-alert', input: 'lab' },
  ],
  delivery: [
    { labelKey: 'aiOps.action.routeBatching', kind: 'delivery.route-batching' },
    { labelKey: 'aiOps.action.etaMessage', kind: 'delivery.eta-message' },
  ],
  admin: [
    { labelKey: 'aiOps.action.fraudSignals', kind: 'admin.fraud-signals' },
    { labelKey: 'aiOps.action.licenceExpiry', kind: 'admin.licence-expiry' },
    { labelKey: 'aiOps.action.settlementAnomalies', kind: 'admin.settlement-anomalies' },
  ],
  support: [
    { labelKey: 'aiOps.action.supportAnswer', kind: 'support.answer', input: 'text', hintKey: 'aiOps.hint.supportQuestion' },
  ],
}

const MAIN_TEXT_KEYS = ['draftText', 'answer', 'draftMessage', 'draftAlertText']

function humanizeKey(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Readable rendering of draft data — sections and rows, never JSON. */
function DraftValue({ value, yes, no }: { value: unknown; yes: string; no: string }) {
  if (value == null || value === '') return null
  if (typeof value === 'boolean') return <span>{value ? yes : no}</span>
  if (typeof value === 'number' || typeof value === 'string') {
    return <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{String(value)}</span>
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return null
    return (
      <ul className="list-disc space-y-1 ps-5">
        {value.map((item, i) => (
          <li key={i}>
            <DraftValue value={item} yes={yes} no={no} />
          </li>
        ))}
      </ul>
    )
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v != null && v !== '',
  )
  if (entries.length === 0) return null
  return (
    <dl className="space-y-1">
      {entries.map(([k, v]) => (
        <div key={k} className="flex flex-wrap gap-x-2">
          <dt className="font-semibold text-sw-muted">{humanizeKey(k)}:</dt>
          <dd className="min-w-0">
            <DraftValue value={v} yes={yes} no={no} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

const labInputCls =
  'min-h-12 w-full min-w-0 rounded-full border border-input bg-sw-card px-4 text-base text-sw-ink outline-none placeholder:text-sw-muted focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'

export function AiOpsPanel({ variant }: { variant: Variant }) {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const [input, setInput] = React.useState('')
  const [labTestName, setLabTestName] = React.useState('')
  const [labValues, setLabValues] = React.useState<LabValue[]>([
    { name: '', value: '', unit: '', refLow: '', refHigh: '', flag: '' },
  ])
  const [draft, setDraft] = React.useState<Draft | null>(null)
  const [busy, setBusy] = React.useState(false)
  const actions = ACTIONS[variant]
  const textAction = actions.find((a) => a.input === 'text')
  const isLab = actions.some((a) => a.input === 'lab')

  function payloadFor(kind: string): Record<string, unknown> {
    const text = input.trim()
    switch (kind) {
      case 'pharmacy.offer-reply': return { medicineName: text }
      case 'doctor.visit-summary': return { doctorNotes: text }
      case 'doctor.rx-draft': return { items: text.split('\n').map((s) => s.trim()).filter(Boolean).map((medicineName) => ({ medicineName })) }
      case 'lab.report-summary':
      case 'lab.critical-value-alert': {
        const num = (v: string) => {
          const n = Number(v)
          return v.trim() !== '' && Number.isFinite(n) ? n : undefined
        }
        return {
          testName: labTestName.trim() || undefined,
          values: labValues
            .filter((v) => v.name.trim() || v.value.trim())
            .map((v) => ({
              name: v.name.trim(),
              value: num(v.value) ?? v.value.trim(),
              unit: v.unit.trim() || undefined,
              refLow: num(v.refLow),
              refHigh: num(v.refHigh),
              flag: v.flag.trim() || undefined,
            })),
        }
      }
      case 'support.answer': return { question: text }
      default: return {}
    }
  }

  async function run(kind: string) {
    setBusy(true)
    try {
      const data = await api.post<{ draft: Draft }>('/ai-ops/draft', {
        kind,
        // AI-ops templates cover the picker languages en/hi/mr/bn/ta today;
        // newer picker languages fall back to Hindi until templates land.
        language: ['en', 'hi', 'mr', 'bn', 'ta'].includes(lang) ? lang : 'hi',
        payload: payloadFor(kind),
      })
      setDraft(data.draft)
    } catch (e) {
      toast.error(friendlyError(e, t('aiOps.draftFailed')))
    } finally { setBusy(false) }
  }

  async function decide(decision: 'APPROVE' | 'REJECT' | 'ESCALATE' | 'UNDO') {
    if (!draft) return
    setBusy(true)
    try {
      const esc = (draft.data as { escalation?: { category?: string; priority?: string; contextSummary?: string } | null }).escalation
      const data = await api.post<{ status: string; note: string; ticketId: string | null }>('/ai-ops/decision', {
        kind: draft.kind, decision, currentStatus: draft.status,
        category: esc?.category, priority: esc?.priority, contextSummary: esc?.contextSummary,
      })
      setDraft({ ...draft, status: data.status })
      toast.success(data.ticketId ? t('aiOps.ticketCreated', { id: data.ticketId }) : data.note)
    } catch (e) {
      toast.error(friendlyError(e, t('aiOps.decisionFailed')))
    } finally { setBusy(false) }
  }

  const mainText = draft
    ? String(draft.data.draftText ?? draft.data.answer ?? draft.data.draftMessage ?? draft.data.draftAlertText ?? '')
    : ''
  const detailEntries = draft
    ? Object.entries(draft.data).filter(
        ([k, v]) => !MAIN_TEXT_KEYS.includes(k) && v != null && v !== '' &&
          !(Array.isArray(v) && v.length === 0),
      )
    : []

  const setLabValue = (i: number, patch: Partial<LabValue>) =>
    setLabValues((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  return (
    <Card className="rounded-sheet border-sw-hairline shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg font-semibold">
          <Sparkles className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden /> {t('pubv2.ai.title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex items-start gap-1.5 text-base leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sw-olive" aria-hidden />
          {t('pubv2.ai.body')}
        </p>
        {textAction && (
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={3}
            aria-label={textAction.hintKey ? t(textAction.hintKey) : undefined}
            placeholder={textAction.hintKey ? t(textAction.hintKey) : undefined}
          />
        )}
        {isLab && (
          <fieldset className="space-y-2.5">
            <legend className="sr-only">{t('aiOps.lab.values')}</legend>
            <input
              value={labTestName}
              onChange={(e) => setLabTestName(e.target.value)}
              aria-label={t('aiOps.lab.testName')}
              placeholder={t('aiOps.lab.testName')}
              className={labInputCls}
            />
            {labValues.map((row, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input
                  value={row.name}
                  onChange={(e) => setLabValue(i, { name: e.target.value })}
                  aria-label={t('aiOps.lab.valueName')}
                  placeholder={t('aiOps.lab.valueName')}
                  className={`${labInputCls} flex-[2_1_8rem]`}
                />
                <input
                  value={row.value}
                  onChange={(e) => setLabValue(i, { value: e.target.value })}
                  inputMode="decimal"
                  aria-label={t('aiOps.lab.value')}
                  placeholder={t('aiOps.lab.value')}
                  className={`${labInputCls} flex-[1_1_5rem]`}
                />
                <input
                  value={row.unit}
                  onChange={(e) => setLabValue(i, { unit: e.target.value })}
                  aria-label={t('aiOps.lab.unit')}
                  placeholder={t('aiOps.lab.unit')}
                  className={`${labInputCls} flex-[1_1_5rem]`}
                />
                <input
                  value={row.refLow}
                  onChange={(e) => setLabValue(i, { refLow: e.target.value })}
                  inputMode="decimal"
                  aria-label={t('aiOps.lab.refLow')}
                  placeholder={t('aiOps.lab.refLow')}
                  className={`${labInputCls} flex-[1_1_5rem]`}
                />
                <input
                  value={row.refHigh}
                  onChange={(e) => setLabValue(i, { refHigh: e.target.value })}
                  inputMode="decimal"
                  aria-label={t('aiOps.lab.refHigh')}
                  placeholder={t('aiOps.lab.refHigh')}
                  className={`${labInputCls} flex-[1_1_5rem]`}
                />
                <input
                  value={row.flag}
                  onChange={(e) => setLabValue(i, { flag: e.target.value })}
                  aria-label={t('aiOps.lab.flag')}
                  placeholder={t('aiOps.lab.flag')}
                  className={`${labInputCls} flex-[1_1_6rem]`}
                />
                {labValues.length > 1 && (
                  <button
                    type="button"
                    aria-label={t('aiOps.lab.removeValue', { n: i + 1 })}
                    onClick={() => setLabValues((rows) => rows.filter((_, j) => j !== i))}
                    className="flex size-12 shrink-0 items-center justify-center rounded-full border border-input text-sw-forest outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 dark:text-sw-cream"
                  >
                    <X className="h-5 w-5" aria-hidden />
                  </button>
                )}
              </div>
            ))}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setLabValues((rows) => [...rows, { name: '', value: '', unit: '', refLow: '', refHigh: '', flag: '' }])}
              className="min-h-12 rounded-full"
            >
              <Plus className="h-4 w-4" aria-hidden /> {t('aiOps.lab.addValue')}
            </Button>
          </fieldset>
        )}
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <Button key={a.kind} size="sm" variant="outline" disabled={busy} onClick={() => run(a.kind)} className="min-h-12 rounded-full">
              {t(a.labelKey)}
            </Button>
          ))}
        </div>
        {draft && (
          <div aria-live="polite" className="space-y-3 rounded-card border border-sw-hairline bg-sw-cream p-4 text-base text-sw-ink dark:bg-white/5 dark:text-sw-cream">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={draft.confidenceBand === 'high' ? 'default' : 'secondary'} className="rounded-full text-sm">
                {t('aiOps.confidence', {
                  pct: Math.round(draft.confidence * 100),
                  band: t(`aiOps.band.${draft.confidenceBand}`),
                })}
              </Badge>
              <Badge variant="outline" className="rounded-full text-sm">
                {t(`aiOps.status.${draft.status}`)}
              </Badge>
              {draft.needsReview && (
                <span className="inline-flex items-center gap-1 text-sm font-medium text-warning">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> {t('aiOps.lowConfidence')}
                </span>
              )}
            </div>
            {mainText && <p className="whitespace-pre-wrap leading-relaxed">{mainText}</p>}
            {detailEntries.length > 0 && (
              <div className="rounded-card bg-sw-sage/70 p-3.5 dark:bg-white/5">
                <p className="mb-2 text-sm font-extrabold uppercase tracking-[0.08em] text-sw-olive dark:text-sw-lime">
                  {t('aiOps.details')}
                </p>
                <dl className="space-y-2">
                  {detailEntries.map(([k, v]) => (
                    <div key={k} className="flex flex-wrap gap-x-2">
                      <dt className="font-semibold text-sw-muted dark:text-sw-cream/75">{humanizeKey(k)}:</dt>
                      <dd className="min-w-0">
                        <DraftValue value={v} yes={t('aiOps.yes')} no={t('aiOps.no')} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            {draft.warnings.map((w) => (
              <p key={w} className="flex items-start gap-1.5 text-sm font-medium text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {w}
              </p>
            ))}
            <p className="text-sm text-sw-muted dark:text-sw-cream/75">
              <span className="font-semibold">{t('aiOps.nextStep')}:</span> {draft.humanNextStep}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy || draft.status !== 'DRAFT'} onClick={() => decide('APPROVE')} className="min-h-12 rounded-full">{t('admin.approve')}</Button>
              <Button size="sm" variant="outline" disabled={busy || draft.status !== 'DRAFT'} onClick={() => decide('REJECT')} className="min-h-12 rounded-full border-destructive/50 bg-transparent text-destructive hover:bg-destructive/10">{t('admin.reject')}</Button>
              <Button size="sm" variant="outline" disabled={busy || !['DRAFT', 'APPROVED'].includes(draft.status)} onClick={() => decide('ESCALATE')} className="min-h-12 rounded-full">{t('aiOps.escalate')}</Button>
              <Button size="sm" variant="ghost" disabled={busy || ['REJECTED', 'UNDONE'].includes(draft.status)} onClick={() => decide('UNDO')} className="min-h-12 rounded-full">{t('aiOps.undo')}</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
