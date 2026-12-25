'use client'

// Patient insurance panel (180-day partition A): policies, eligibility,
// cashless pre-auths, claim tracker with document checklist + upload.
// Honest states throughout: policies start UNVERIFIED, eligibility
// UNKNOWN, pre-auths/claims DRAFT — submission/approval only ever come
// from the insurer/TPA, and the panel says so when no provider is
// configured yet.
// i18n keys: insurance.* — see ~/workspace/ruralapp-180d-parts/A/i18n-keys.json
// (integrator merges into src/lib/i18n/{en,hi}.ts).
import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  Loader2,
  Plus,
  Upload,
  Send,
  Trash2,
  CheckCircle2,
  Circle,
  ShieldCheck,
  Check,
} from 'lucide-react'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { LoadingState as DesignLoadingState } from '@/components/design/states'
import { EmptyArt, fmtDate, safeNumber, statusLabel, tOr, useInFlightGuard } from './kit'
import { friendlyError } from '@/lib/friendly-error'

interface Policy {
  id: string
  insurerName: string
  policyNumberMasked: string
  planName: string | null
  sumInsuredPaise: number | null
  validTo: string
  status: string
  verificationStatus: string
  eligibilityStatus: string
}

interface PreAuth {
  id: string
  insurerName: string | null
  serviceType: string
  status: string
  treatmentSummary: string
  estimatedAmountPaise: number
  approvedAmountPaise: number | null
  insurerRef: string | null
  queryText: string | null
  rejectionReason: string | null
}

interface Claim {
  id: string
  insurerName: string | null
  claimType: string
  serviceType: string
  status: string
  claimedAmountPaise: number
  approvedAmountPaise: number | null
  insurerClaimRef: string | null
  queryText: string | null
  rejectionReason: string | null
  documents: { id: string; docType: string; fileName: string }[]
  checklist: { complete: boolean; required: string[]; missing: string[] }
}

const SERVICE_TYPES = ['MEDICINE', 'CONSULT', 'LAB', 'HOSPITAL']
const DOC_TYPES = [
  'POLICY_CARD', 'ID_PROOF', 'PRESCRIPTION', 'INVOICE_BILL',
  'DISCHARGE_SUMMARY', 'LAB_REPORT', 'DOCTOR_NOTES', 'PREAUTH_APPROVAL',
  'PAYMENT_RECEIPT', 'BANK_DETAILS', 'OTHER',
]

const selectClass =
  'min-h-14 w-full rounded-2xl border border-input bg-sw-card px-5 text-base text-sw-ink outline-none focus-visible:border-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/40'

export function InsurancePanel() {
  const t = useT()
  const guard = useInFlightGuard()
  const { confirm, confirmDialog } = useConfirm()
  const [policies, setPolicies] = React.useState<Policy[]>([])
  const [preAuths, setPreAuths] = React.useState<PreAuth[]>([])
  const [claims, setClaims] = React.useState<Claim[]>([])
  const [providerConfigured, setProviderConfigured] = React.useState(false)
  const [unavailable, setUnavailable] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [showPolicyForm, setShowPolicyForm] = React.useState(false)
  const [showPreAuthForm, setShowPreAuthForm] = React.useState(false)
  const [showClaimForm, setShowClaimForm] = React.useState(false)
  const [policyForm, setPolicyForm] = React.useState({
    insurerName: '', insurerCode: '', policyNumber: '', planName: '',
    policyType: 'INDIVIDUAL', sumInsuredRupees: '', validFrom: '', validTo: '',
  })
  const [preAuthForm, setPreAuthForm] = React.useState({
    policyId: '', serviceType: 'HOSPITAL', treatmentSummary: '', estimatedRupees: '',
  })
  const [claimForm, setClaimForm] = React.useState({
    policyId: '', claimType: 'REIMBURSEMENT', serviceType: 'MEDICINE',
    claimedRupees: '', description: '',
  })
  const [uploadDocType, setUploadDocType] = React.useState<Record<string, string>>({})

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      // Partial data: one failing list must not blank the other two.
      const [p, pa, cl] = await Promise.allSettled([
        api.get<{ items: Policy[]; providerConfigured: boolean }>('/insurance/policies'),
        api.get<{ items: PreAuth[] }>('/insurance/pre-auths'),
        api.get<{ items: Claim[] }>('/insurance/claims'),
      ])
      if (p.status === 'rejected' && pa.status === 'rejected' && cl.status === 'rejected') {
        throw p.reason
      }
      if (p.status === 'fulfilled') {
        setPolicies(Array.isArray(p.value.items) ? p.value.items : [])
        setProviderConfigured(Boolean(p.value.providerConfigured))
      }
      if (pa.status === 'fulfilled') setPreAuths(Array.isArray(pa.value.items) ? pa.value.items : [])
      if (cl.status === 'fulfilled') setClaims(Array.isArray(cl.value.items) ? cl.value.items : [])
      setUnavailable(false)
    } catch {
      // 503 SCHEMA_PENDING until the integrator migrates — honest state.
      setUnavailable(true)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const rupeesToPaise = (v: string) => Math.round(safeNumber(v) * 100)
  const validAmount = (v: string) => Number.isFinite(Number(v)) && Number(v) > 0

  const addPolicy = async () => {
    if (!policyForm.insurerName.trim() || !policyForm.policyNumber.trim()) {
      toast.error(tOr(t, 'insurance.policyRequired', 'Insurer name and policy number are required'))
      return
    }
    if (!policyForm.validFrom || !policyForm.validTo || policyForm.validTo < policyForm.validFrom) {
      toast.error(tOr(t, 'insurance.policyDates', 'Check the policy start and end dates'))
      return
    }
    if (policyForm.sumInsuredRupees && !validAmount(policyForm.sumInsuredRupees)) {
      toast.error(tOr(t, 'insurance.amountInvalid', 'Enter a valid amount in rupees'))
      return
    }
    if (!guard.tryStart(String('policy'))) return
    setBusy('policy')
    try {
      await api.post('/insurance/policies', {
        insurerName: policyForm.insurerName.trim(),
        insurerCode: policyForm.insurerCode.trim() || policyForm.insurerName.trim().toUpperCase().replace(/\s+/g, '_'),
        policyNumber: policyForm.policyNumber.trim(),
        planName: policyForm.planName.trim() || undefined,
        policyType: policyForm.policyType,
        sumInsuredPaise: policyForm.sumInsuredRupees
          ? rupeesToPaise(policyForm.sumInsuredRupees) : undefined,
        validFrom: policyForm.validFrom,
        validTo: policyForm.validTo,
      })
      toast.success(t('insurance.policyAdded'))
      setShowPolicyForm(false)
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('insurance.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const checkEligibility = async (id: string) => {
    if (!guard.tryStart(String(`elig-${id}`))) return
    setBusy(`elig-${id}`)
    try {
      const r = await api.post<{ eligibilityStatus: string }>(`/insurance/policies/${id}/eligibility`, {})
      toast.success(statusLabel(t, 'insurance.eligibility', r.eligibilityStatus || 'UNKNOWN'))
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('insurance.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const cancelPolicy = async (id: string) => {
    if (!await confirm(t('insurance.cancelPolicyConfirm'), { destructive: true })) return
    if (!guard.tryStart(String(`cancel-${id}`))) return
    setBusy(`cancel-${id}`)
    try {
      await api.del(`/insurance/policies/${id}`)
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('insurance.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const createPreAuth = async () => {
    if (!(preAuthForm.policyId || policies[0]?.id)) {
      toast.error(tOr(t, 'insurance.policyFirst', 'Add a policy first'))
      return
    }
    if (!preAuthForm.treatmentSummary.trim() || !validAmount(preAuthForm.estimatedRupees)) {
      toast.error(tOr(t, 'insurance.preAuthRequired', 'Treatment summary and a valid estimated amount are required'))
      return
    }
    if (!guard.tryStart(String('preauth'))) return
    setBusy('preauth')
    try {
      await api.post('/insurance/pre-auths', {
        policyId: preAuthForm.policyId || policies[0]?.id,
        serviceType: preAuthForm.serviceType,
        treatmentSummary: preAuthForm.treatmentSummary.trim(),
        estimatedAmountPaise: rupeesToPaise(preAuthForm.estimatedRupees),
      })
      toast.success(t('insurance.draftCreated'))
      setShowPreAuthForm(false)
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('insurance.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const createClaim = async () => {
    if (!(claimForm.policyId || policies[0]?.id)) {
      toast.error(tOr(t, 'insurance.policyFirst', 'Add a policy first'))
      return
    }
    if (!validAmount(claimForm.claimedRupees)) {
      toast.error(tOr(t, 'insurance.amountInvalid', 'Enter a valid amount in rupees'))
      return
    }
    if (!guard.tryStart(String('claim'))) return
    setBusy('claim')
    try {
      await api.post('/insurance/claims', {
        policyId: claimForm.policyId || policies[0]?.id,
        claimType: claimForm.claimType,
        serviceType: claimForm.serviceType,
        claimedAmountPaise: rupeesToPaise(claimForm.claimedRupees),
        description: claimForm.description.trim() || undefined,
      })
      toast.success(t('insurance.draftCreated'))
      setShowClaimForm(false)
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('insurance.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const submit = async (kind: 'pre-auths' | 'claims', id: string) => {
    if (!guard.tryStart(String(`submit-${id}`))) return
    setBusy(`submit-${id}`)
    try {
      await api.post(`/insurance/${kind}/${id}/submit`, {})
      toast.success(t('insurance.submittedNote'))
      await load()
    } catch (e) {
      // 503 INSURANCE_NOT_CONFIGURED / DOCUMENTS_INCOMPLETE — honest
      // server message, record stays DRAFT.
      toast.error(friendlyError(e, t('insurance.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const uploadDocument = async (claimId: string, file: File | null) => {
    if (!file) return
    if (!guard.tryStart(String(`upload-${claimId}`))) return
    setBusy(`upload-${claimId}`)
    try {
      const form = new FormData()
      form.set('file', file)
      form.set('docType', uploadDocType[claimId] || 'INVOICE_BILL')
      form.set('claimId', claimId)
      const res = await fetch('/api/v1/insurance/documents', { method: 'POST', body: form })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        throw new Error(json?.error?.message || t('insurance.errorGeneric'))
      }
      toast.success(t('insurance.documentUploaded'))
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('insurance.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  if (loading && policies.length === 0 && preAuths.length === 0 && claims.length === 0) {
    return (
      <section className="p-card p-5 sm:p-6">
        <DesignLoadingState label={t('insurance.loading')} rows={2} />
      </section>
    )
  }

  if (unavailable) {
    return (
      <section className="p-card p-5 sm:p-6">
        <Eyebrow>{t('pat2.insurance.eyebrow')}</Eyebrow>
        <h2 className="mt-2 text-xl font-semibold tracking-tight text-sw-forest sm:text-2xl">
          {t('insurance.title')}
        </h2>
        <div className="mt-5">
          <EmptyArt kind="shield"
           
            title={t('insurance.title')}
            sub={t('insurance.unavailable')}
            action={
              <ArrowButton onClick={load}>
                {t('common.retry')}
              </ArrowButton>
            }
          />
        </div>
      </section>
    )
  }

  const statusBadge = (status: string) => (
    <Badge variant={status === 'APPROVED' || status === 'SETTLED' ? 'lime'
      : status === 'REJECTED' || status === 'CANCELLED' ? 'destructive' : 'secondary'}>
      {statusLabel(t, 'insurance.status', status)}
    </Badge>
  )

  // Honest stage tracker: stages come from the server status enums
  // (src/lib/insurance.ts); QUERIED sits on the review stage, a
  // rejection on the decision stage. Cancelled records show no tracker.
  const stageTracker = (stages: string[], status: string, stageIndex: number) => {
    if (status === 'CANCELLED' || stageIndex < 0) return null
    return (
      <ol className="grid" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}>
        {stages.map((stage, idx) => {
          const done = idx < stageIndex
          const isCurrent = idx === stageIndex
          return (
            <li
              key={stage}
              aria-current={isCurrent ? 'step' : undefined}
              className="relative flex flex-col items-center px-0.5 text-center"
            >
              {idx > 0 && (
                <span
                  aria-hidden
                  className={`absolute top-5 end-1/2 sm:top-6 h-0.5 w-full ${
                    done || isCurrent ? 'bg-sw-forest' : 'bg-sw-hairline'
                  }`}
                />
              )}
              <span
                aria-hidden
                className={`relative z-10 flex size-12 items-center justify-center rounded-full ${
                  done
                    ? 'bg-sw-forest text-sw-lime'
                    : isCurrent
                      ? status === 'REJECTED'
                        ? 'bg-destructive text-destructive-foreground ring-4 ring-destructive/15'
                        : 'bg-sw-lime text-sw-forest ring-4 ring-sw-mint'
                      : 'bg-sw-sage text-sw-muted'
                }`}
              >
                {done ? <Check className="size-6" /> : <span className="text-base font-bold tabular-nums">{idx + 1}</span>}
              </span>
              <span
                className={`mt-2 text-sm leading-snug break-words ${
                  isCurrent
                    ? 'font-semibold text-sw-forest'
                    : done
                      ? 'font-medium text-sw-forest'
                      : 'text-sw-muted'
                }`}
              >
                {statusLabel(t, 'insurance.status', stage)}
              </span>
            </li>
          )
        })}
      </ol>
    )
  }

  const claimStageIndex = (status: string) =>
    ({ DRAFT: 0, SUBMITTED: 1, UNDER_REVIEW: 2, QUERIED: 2, APPROVED: 3,
       PARTIALLY_APPROVED: 3, REJECTED: 3, SETTLED: 4, CLOSED: 4 } as Record<string, number>)[status] ?? -1

  const preAuthStageIndex = (status: string) =>
    ({ DRAFT: 0, SUBMITTED: 1, QUERIED: 1, APPROVED: 2,
       PARTIALLY_APPROVED: 2, REJECTED: 2 } as Record<string, number>)[status] ?? -1

  const policyOptions = policies
    .filter((p) => p.status === 'ACTIVE')
    .map((p) => (
      <option key={p.id} value={p.id}>{p.insurerName} {p.policyNumberMasked}</option>
    ))

  const emptyNote = (text: string) => (
    <p className="rounded-card border border-dashed border-sw-hairline bg-sw-sage/50 p-5 text-base leading-relaxed text-sw-muted">
      {text}
    </p>
  )

  const amountTile = (label: string, paise: number) => (
    <div className="rounded-card bg-sw-sage p-4">
      <p className="text-sm text-sw-muted">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums text-sw-forest">
        {formatINR(safeNumber(paise))}
      </p>
    </div>
  )

  return (
    <section className="space-y-8 p-card p-5 sm:p-6">
      {confirmDialog}
      <header>
        <Eyebrow>{t('pat2.insurance.eyebrow')}</Eyebrow>
        <h2 className="mt-2 text-xl font-semibold tracking-tight text-sw-forest sm:text-2xl">
          {t('insurance.title')}
        </h2>
        <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">
          {t('insurance.subtitle')}
        </p>
        {!providerConfigured && (
          <p className="mt-4 flex items-start gap-2.5 rounded-card bg-sw-sage p-4 text-base leading-relaxed text-sw-forest">
            <ShieldCheck className="mt-0.5 size-6 shrink-0 text-sw-olive" aria-hidden />
            {t('insurance.providerOff')}
          </p>
        )}
      </header>

      {/* Policies */}
      <section className="space-y-4 border-t border-sw-hairline pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xl font-semibold text-sw-forest">{t('insurance.policiesTitle')}</h3>
          <Button size="sm" variant="outline" onClick={() => setShowPolicyForm(!showPolicyForm)}>
            <Plus className="size-5" aria-hidden />
            {t('insurance.addPolicy')}
          </Button>
        </div>
        {policies.length === 0 && !showPolicyForm && emptyNote(t('insurance.noPolicies'))}
        {policies.map((p) => (
          <article key={p.id} className="space-y-3 rounded-card border border-sw-hairline p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="me-1 text-lg font-semibold text-sw-forest">{p.insurerName}</h4>
              <span className="rounded-full bg-sw-sage px-3 py-1.5 font-mono text-sm text-sw-forest">
                {p.policyNumberMasked}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">{t(`insurance.policyStatus.${p.status}`)}</Badge>
              <Badge variant="sticker">{t(`insurance.verification.${p.verificationStatus}`)}</Badge>
              <Badge variant="sticker">{t(`insurance.eligibility.${p.eligibilityStatus}`)}</Badge>
            </div>
            <p className="text-base leading-relaxed text-sw-muted">
              {p.planName ? `${p.planName} · ` : ''}
              {p.sumInsuredPaise != null ? `${t('insurance.sumInsured')}: ${formatINR(p.sumInsuredPaise)} · ` : ''}
              {t('insurance.validTo')}: {fmtDate(p.validTo)}
            </p>
            {p.status === 'ACTIVE' && (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="outline" disabled={busy === `elig-${p.id}`}
                  onClick={() => checkEligibility(p.id)}>
                  {busy === `elig-${p.id}` && <Loader2 className="size-5 animate-spin" aria-hidden />}
                  {t('insurance.eligibilityButton')}
                </Button>
                <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10"
                  disabled={busy === `cancel-${p.id}`}
                  onClick={() => cancelPolicy(p.id)}>
                  <Trash2 className="size-5" aria-hidden />
                  {t('insurance.cancelPolicy')}
                </Button>
              </div>
            )}
          </article>
        ))}
        {showPolicyForm && (
          <div className="grid gap-4 rounded-card bg-sw-sage/60 p-5">
            <div className="grid gap-2">
              <Label htmlFor="ins-name" className="text-base font-semibold text-sw-forest">{t('insurance.insurerName')}</Label>
              <Input id="ins-name" value={policyForm.insurerName}
                onChange={(e) => setPolicyForm({ ...policyForm, insurerName: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="ins-number" className="text-base font-semibold text-sw-forest">{t('insurance.policyNumber')}</Label>
              <Input id="ins-number" autoComplete="off" value={policyForm.policyNumber}
                onChange={(e) => setPolicyForm({ ...policyForm, policyNumber: e.target.value })} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="ins-from" className="text-base font-semibold text-sw-forest">{t('insurance.validFrom')}</Label>
                <Input id="ins-from" type="date" value={policyForm.validFrom}
                  onChange={(e) => setPolicyForm({ ...policyForm, validFrom: e.target.value })} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="ins-to" className="text-base font-semibold text-sw-forest">{t('insurance.validTo')}</Label>
                <Input id="ins-to" type="date" value={policyForm.validTo}
                  onChange={(e) => setPolicyForm({ ...policyForm, validTo: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="ins-sum" className="text-base font-semibold text-sw-forest">{t('insurance.sumInsuredRupees')}</Label>
              <Input id="ins-sum" inputMode="numeric" value={policyForm.sumInsuredRupees}
                onChange={(e) => setPolicyForm({ ...policyForm, sumInsuredRupees: e.target.value })} />
            </div>
            <ArrowButton size="sm" className="justify-self-start" disabled={busy === 'policy'} onClick={addPolicy}>
              {busy === 'policy' && <Loader2 className="size-5 animate-spin" aria-hidden />}
              {t('insurance.savePolicy')}
            </ArrowButton>
          </div>
        )}
      </section>

      {/* Pre-auths */}
      <section className="space-y-4 border-t border-sw-hairline pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xl font-semibold text-sw-forest">{t('insurance.preAuthsTitle')}</h3>
          <Button size="sm" variant="outline" disabled={policies.length === 0}
            onClick={() => setShowPreAuthForm(!showPreAuthForm)}>
            <Plus className="size-5" aria-hidden />
            {t('insurance.newPreAuth')}
          </Button>
        </div>
        {preAuths.length === 0 && !showPreAuthForm && emptyNote(t('insurance.noPreAuths'))}
        {preAuths.map((p) => (
          <article key={p.id} className="space-y-4 rounded-card border border-sw-hairline p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="me-1 text-lg font-semibold text-sw-forest">{p.insurerName || ''}</h4>
              {statusBadge(p.status)}
              <Badge variant="sticker">{t(`insurance.service.${p.serviceType}`)}</Badge>
            </div>
            {stageTracker(['DRAFT', 'SUBMITTED', 'APPROVED'], p.status, preAuthStageIndex(p.status))}
            <p className="text-base leading-relaxed text-sw-muted">{p.treatmentSummary}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {amountTile(t('insurance.estimatedAmount'), p.estimatedAmountPaise)}
              {p.approvedAmountPaise != null &&
                amountTile(t('insurance.approvedAmount'), p.approvedAmountPaise)}
            </div>
            {p.insurerRef && (
              <p className="text-base text-sw-muted">
                {t('insurance.insurerRef')}:{' '}
                <span className="font-medium text-sw-forest">{p.insurerRef}</span>
              </p>
            )}
            {p.queryText && (
              <p className="rounded-card bg-sw-sage p-4 text-base leading-relaxed text-sw-forest">
                <span className="font-semibold">{t('insurance.queryLabel')}:</span> {p.queryText}
              </p>
            )}
            {p.rejectionReason && (
              <p className="rounded-card border border-destructive/30 bg-destructive/5 p-4 text-base leading-relaxed text-sw-ink">
                <span className="font-semibold">{t('insurance.rejectionLabel')}:</span> {p.rejectionReason}
              </p>
            )}
            {(p.status === 'DRAFT' || p.status === 'QUERIED') && (
              <ArrowButton size="sm" disabled={busy === `submit-${p.id}`}
                onClick={() => submit('pre-auths', p.id)}>
                <span className="inline-flex items-center gap-2">
                  <Send className="size-5" aria-hidden />
                  {t('insurance.submitButton')}
                </span>
              </ArrowButton>
            )}
          </article>
        ))}
        {showPreAuthForm && (
          <div className="grid gap-4 rounded-card bg-sw-sage/60 p-5">
            <div className="grid gap-2">
              <Label htmlFor="pa-policy" className="text-base font-semibold text-sw-forest">{t('insurance.selectPolicy')}</Label>
              <select id="pa-policy" className={selectClass} value={preAuthForm.policyId}
                onChange={(e) => setPreAuthForm({ ...preAuthForm, policyId: e.target.value })}>
                {policyOptions}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pa-service" className="text-base font-semibold text-sw-forest">{t('insurance.serviceType')}</Label>
              <select id="pa-service" className={selectClass} value={preAuthForm.serviceType}
                onChange={(e) => setPreAuthForm({ ...preAuthForm, serviceType: e.target.value })}>
                {SERVICE_TYPES.map((s) => (
                  <option key={s} value={s}>{t(`insurance.service.${s}`)}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pa-summary" className="text-base font-semibold text-sw-forest">{t('insurance.treatmentSummary')}</Label>
              <Input id="pa-summary" value={preAuthForm.treatmentSummary}
                onChange={(e) => setPreAuthForm({ ...preAuthForm, treatmentSummary: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pa-amount" className="text-base font-semibold text-sw-forest">{t('insurance.estimatedRupees')}</Label>
              <Input id="pa-amount" inputMode="numeric" value={preAuthForm.estimatedRupees}
                onChange={(e) => setPreAuthForm({ ...preAuthForm, estimatedRupees: e.target.value })} />
            </div>
            <ArrowButton size="sm" className="justify-self-start" disabled={busy === 'preauth'} onClick={createPreAuth}>
              {busy === 'preauth' && <Loader2 className="size-5 animate-spin" aria-hidden />}
              {t('insurance.createDraft')}
            </ArrowButton>
          </div>
        )}
      </section>

      {/* Claims */}
      <section className="space-y-4 border-t border-sw-hairline pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xl font-semibold text-sw-forest">{t('insurance.claimsTitle')}</h3>
          <Button size="sm" variant="outline" disabled={policies.length === 0}
            onClick={() => setShowClaimForm(!showClaimForm)}>
            <Plus className="size-5" aria-hidden />
            {t('insurance.newClaim')}
          </Button>
        </div>
        {claims.length === 0 && !showClaimForm && emptyNote(t('insurance.noClaims'))}
        {claims.map((c) => (
          <article key={c.id} className="space-y-4 rounded-card border border-sw-hairline p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="me-1 text-lg font-semibold text-sw-forest">{c.insurerName || ''}</h4>
              {statusBadge(c.status)}
              <Badge variant="sticker">
                {t(`insurance.claimType.${c.claimType}`)} · {t(`insurance.service.${c.serviceType}`)}
              </Badge>
            </div>
            {stageTracker(
              ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'SETTLED'],
              c.status,
              claimStageIndex(c.status),
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {amountTile(t('insurance.claimedAmount'), c.claimedAmountPaise)}
              {c.approvedAmountPaise != null &&
                amountTile(t('insurance.approvedAmount'), c.approvedAmountPaise)}
            </div>
            {c.insurerClaimRef && (
              <p className="text-base text-sw-muted">
                {t('insurance.insurerRef')}:{' '}
                <span className="font-medium text-sw-forest">{c.insurerClaimRef}</span>
              </p>
            )}
            {c.queryText && (
              <p className="rounded-card bg-sw-sage p-4 text-base leading-relaxed text-sw-forest">
                <span className="font-semibold">{t('insurance.queryLabel')}:</span> {c.queryText}
              </p>
            )}
            {c.rejectionReason && (
              <p className="rounded-card border border-destructive/30 bg-destructive/5 p-4 text-base leading-relaxed text-sw-ink">
                <span className="font-semibold">{t('insurance.rejectionLabel')}:</span> {c.rejectionReason}
              </p>
            )}

            <div className="rounded-card bg-sw-sage/60 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-base font-semibold text-sw-forest">{t('insurance.checklistTitle')}</p>
                <p className="text-sm font-medium tabular-nums text-sw-muted">
                  {t('pat2.insurance.docsProgress', {
                    done: c.checklist.required.length - c.checklist.missing.length,
                    total: c.checklist.required.length,
                  })}
                </p>
              </div>
              <ul className="mt-2 divide-y divide-sw-hairline">
                {c.checklist.required.map((d) => {
                  const present = !c.checklist.missing.includes(d)
                  return (
                    <li key={d} className="flex min-h-12 items-center gap-3 py-2 text-base">
                      {present ? (
                        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
                          <CheckCircle2 className="size-5" />
                        </span>
                      ) : (
                        <Circle className="size-8 shrink-0 p-1 text-sw-muted" aria-hidden />
                      )}
                      <span className={present ? 'text-sw-muted' : 'font-medium text-sw-forest'}>
                        {t(`insurance.docType.${d}`)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>

            {c.status === 'DRAFT' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor={`doc-type-${c.id}`} className="text-base font-semibold text-sw-forest">{t('insurance.docTypeLabel')}</Label>
                  <select id={`doc-type-${c.id}`} className={selectClass}
                    value={uploadDocType[c.id] || 'INVOICE_BILL'}
                    onChange={(e) => setUploadDocType({ ...uploadDocType, [c.id]: e.target.value })}>
                    {DOC_TYPES.map((d) => (
                      <option key={d} value={d}>{t(`insurance.docType.${d}`)}</option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`doc-file-${c.id}`} className="text-base font-semibold text-sw-forest">{t('insurance.chooseFile')}</Label>
                  <Input id={`doc-file-${c.id}`} type="file" accept=".pdf,image/*"
                    disabled={busy === `upload-${c.id}`}
                    onChange={(e) => uploadDocument(c.id, e.target.files?.[0] ?? null)} />
                </div>
                <ArrowButton size="sm" className="justify-self-start"
                  disabled={busy === `submit-${c.id}` || !c.checklist.complete}
                  onClick={() => submit('claims', c.id)}>
                  <span className="inline-flex items-center gap-2">
                    <Send className="size-5" aria-hidden />
                    {t('insurance.submitButton')}
                  </span>
                </ArrowButton>
                {!c.checklist.complete && (
                  <p className="text-base leading-relaxed text-sw-muted sm:col-span-2">{t('insurance.missingDocs')}</p>
                )}
              </div>
            )}
            {c.documents.length > 0 && (
              <p className="flex items-start gap-2 text-base text-sw-muted">
                <Upload className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
                {c.documents.map((d) => d.fileName).join(', ')}
              </p>
            )}
          </article>
        ))}
        {showClaimForm && (
          <div className="grid gap-4 rounded-card bg-sw-sage/60 p-5">
            <div className="grid gap-2">
              <Label htmlFor="cl-policy" className="text-base font-semibold text-sw-forest">{t('insurance.selectPolicy')}</Label>
              <select id="cl-policy" className={selectClass} value={claimForm.policyId}
                onChange={(e) => setClaimForm({ ...claimForm, policyId: e.target.value })}>
                {policyOptions}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="cl-type" className="text-base font-semibold text-sw-forest">{t('insurance.claimTypeLabel')}</Label>
                <select id="cl-type" className={selectClass} value={claimForm.claimType}
                  onChange={(e) => setClaimForm({ ...claimForm, claimType: e.target.value })}>
                  <option value="REIMBURSEMENT">{t('insurance.claimType.REIMBURSEMENT')}</option>
                  <option value="CASHLESS">{t('insurance.claimType.CASHLESS')}</option>
                </select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="cl-service" className="text-base font-semibold text-sw-forest">{t('insurance.serviceType')}</Label>
                <select id="cl-service" className={selectClass} value={claimForm.serviceType}
                  onChange={(e) => setClaimForm({ ...claimForm, serviceType: e.target.value })}>
                  {SERVICE_TYPES.map((s) => (
                    <option key={s} value={s}>{t(`insurance.service.${s}`)}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="cl-amount" className="text-base font-semibold text-sw-forest">{t('insurance.claimedRupees')}</Label>
              <Input id="cl-amount" inputMode="numeric" value={claimForm.claimedRupees}
                onChange={(e) => setClaimForm({ ...claimForm, claimedRupees: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="cl-desc" className="text-base font-semibold text-sw-forest">{t('insurance.description')}</Label>
              <Input id="cl-desc" value={claimForm.description}
                onChange={(e) => setClaimForm({ ...claimForm, description: e.target.value })} />
            </div>
            <ArrowButton size="sm" className="justify-self-start" disabled={busy === 'claim'} onClick={createClaim}>
              {busy === 'claim' && <Loader2 className="size-5 animate-spin" aria-hidden />}
              {t('insurance.createDraft')}
            </ArrowButton>
          </div>
        )}
      </section>
    </section>
  )
}
