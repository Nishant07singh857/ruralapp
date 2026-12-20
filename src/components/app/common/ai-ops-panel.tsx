'use client'

// AI Ops copilot panel (10/10). Drafts only: confidence + warnings shown,
// human approves/rejects/escalates/undoes. Nothing is auto-sent or
// auto-executed — approval records the decision, the human then acts in
// the existing flow. Labels are inline Hinglish/English until i18n keys
// land (packs intentionally untouched in this phase).

import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Sparkles, ShieldCheck, AlertTriangle } from 'lucide-react'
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

const ACTIONS: Record<Variant, Array<{ label: string; kind: string; input?: 'text' | 'json'; hint?: string }>> = {
  pharmacy: [
    { label: 'Stock / expiry alerts', kind: 'pharmacy.stock-expiry-alerts' },
    { label: 'Demand forecast', kind: 'admin.demand-forecast' },
    { label: 'Offer reply draft', kind: 'pharmacy.offer-reply', input: 'text', hint: 'Medicine name likhein' },
  ],
  doctor: [
    { label: 'Visit summary draft', kind: 'doctor.visit-summary', input: 'text', hint: 'Apne notes likhein (diagnosis AI nahi banayega)' },
    { label: 'Rx draft (doctor-chosen)', kind: 'doctor.rx-draft', input: 'text', hint: 'Har line me ek medicine jo aapne chuni hai' },
  ],
  lab: [
    { label: 'Report summary draft', kind: 'lab.report-summary', input: 'json', hint: '{"testName":"CBC","values":[{"name":"Hb","value":9,"unit":"g/dL","refLow":12,"refHigh":15}]}' },
    { label: 'Critical value check', kind: 'lab.critical-value-alert', input: 'json', hint: '{"testName":"CBC","values":[{"name":"K","value":6.5,"flag":"CRITICAL"}]}' },
  ],
  delivery: [
    { label: 'Route batching suggestion', kind: 'delivery.route-batching' },
    { label: 'ETA message draft', kind: 'delivery.eta-message' },
  ],
  admin: [
    { label: 'Fraud signals', kind: 'admin.fraud-signals' },
    { label: 'Licence expiry', kind: 'admin.licence-expiry' },
    { label: 'Settlement anomalies', kind: 'admin.settlement-anomalies' },
  ],
  support: [
    { label: 'Support answer (order se)', kind: 'support.answer', input: 'text', hint: 'Apna sawaal likhein, jaise: mera order kahan hai?' },
  ],
}

function payloadFor(kind: string, input: string): Record<string, unknown> {
  const text = input.trim()
  switch (kind) {
    case 'pharmacy.offer-reply': return { medicineName: text }
    case 'doctor.visit-summary': return { doctorNotes: text }
    case 'doctor.rx-draft': return { items: text.split('\n').map((s) => s.trim()).filter(Boolean).map((medicineName) => ({ medicineName })) }
    case 'lab.report-summary':
    case 'lab.critical-value-alert': return JSON.parse(text || '{}')
    case 'support.answer': return { question: text }
    default: return {}
  }
}

export function AiOpsPanel({ variant }: { variant: Variant }) {
  const t = useT()
  // Key pending in i18n packs (reported): English fallback, never raw key.
  const undoLabel = (() => {
    const v = t('common.undo')
    return v === 'common.undo' ? 'Undo' : v
  })()
  const lang = useAppStore((s) => s.lang)
  const [input, setInput] = React.useState('')
  const [draft, setDraft] = React.useState<Draft | null>(null)
  const [busy, setBusy] = React.useState(false)
  const actions = ACTIONS[variant]
  const needsInput = actions.some((a) => a.input)

  async function run(kind: string) {
    setBusy(true)
    try {
      const data = await api.post<{ draft: Draft }>('/ai-ops/draft', {
        kind,
        // AI-ops templates cover the picker languages en/hi/mr/bn/ta today;
        // newer picker languages fall back to Hindi until templates land.
        language: ['en', 'hi', 'mr', 'bn', 'ta'].includes(lang) ? lang : 'hi',
        payload: payloadFor(kind, input),
      })
      setDraft(data.draft)
    } catch (e) {
      toast.error(friendlyError(e, 'AI ops draft failed'))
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
      toast.success(data.ticketId ? `Human support ticket ban gaya: ${data.ticketId}` : data.note)
    } catch (e) {
      toast.error(friendlyError(e, 'Decision failed'))
    } finally { setBusy(false) }
  }

  const mainText = draft
    ? String(draft.data.draftText ?? draft.data.answer ?? draft.data.draftMessage ?? draft.data.draftAlertText ?? '')
    : ''

  return (
    <Card className="rounded-sheet border-sw-hairline shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg font-semibold">
          <Sparkles className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden /> {t('pubv2.ai.title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex items-start gap-1.5 text-base leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sw-olive" />
          {t('pubv2.ai.body')}
        </p>
        {needsInput && (
          <Textarea value={input} onChange={(e) => setInput(e.target.value)} rows={3}
            placeholder={actions.find((a) => a.input)?.hint} />
        )}
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <Button key={a.kind} size="sm" variant="outline" disabled={busy} onClick={() => run(a.kind)} className="min-h-12 rounded-full">
              {a.label}
            </Button>
          ))}
        </div>
        {draft && (
          <div className="space-y-2 rounded-card border border-sw-hairline bg-sw-cream p-4 text-base text-sw-ink">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={draft.confidenceBand === 'high' ? 'default' : 'secondary'} className="rounded-full text-sm">
                Confidence {Math.round(draft.confidence * 100)}% ({draft.confidenceBand})
              </Badge>
              <Badge variant="outline" className="rounded-full text-sm">{draft.status}</Badge>
              {draft.needsReview && (
                <span className="inline-flex items-center gap-1 text-sm font-medium text-warning">
                  <AlertTriangle className="h-3.5 w-3.5" /> Low confidence — dhyaan se check karein
                </span>
              )}
            </div>
            {mainText && <p className="whitespace-pre-wrap">{mainText}</p>}
            <pre className="max-h-56 overflow-auto rounded-card bg-sw-sage p-3 text-sm whitespace-pre-wrap text-sw-ink">
              {JSON.stringify(draft.data, null, 2)}
            </pre>
            {draft.warnings.map((w) => (
              <p key={w} className="text-sm font-medium text-warning">⚠ {w}</p>
            ))}
            <p className="text-sm text-sw-muted">Next step: {draft.humanNextStep}</p>
            <div className="flex flex-wrap gap-6">
              <Button size="sm" disabled={busy || draft.status !== 'DRAFT'} onClick={() => decide('APPROVE')} className="min-h-12 rounded-full">{t('admin.approve')}</Button>
              <Button size="sm" variant="outline" disabled={busy || draft.status !== 'DRAFT'} onClick={() => decide('REJECT')} className="min-h-12 rounded-full border-destructive/50 bg-transparent text-destructive hover:bg-destructive/10">{t('admin.reject')}</Button>
              <Button size="sm" variant="outline" disabled={busy || !['DRAFT', 'APPROVED'].includes(draft.status)} onClick={() => decide('ESCALATE')} className="min-h-12 rounded-full">{t('aiOps.escalate')}</Button>
              <Button size="sm" variant="ghost" disabled={busy || ['REJECTED', 'UNDONE'].includes(draft.status)} onClick={() => decide('UNDO')} className="min-h-12 rounded-full">{undoLabel}</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
