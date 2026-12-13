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
import { api } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  Umbrella, Loader2, Plus, Upload, Send, Trash2, CheckCircle2, Circle,
} from 'lucide-react'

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

const selectClass = 'min-h-12 rounded-md border border-input bg-background px-2 text-base w-full'

export function InsurancePanel() {
  const t = useT()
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
      const [p, pa, cl] = await Promise.all([
        api.get<{ items: Policy[]; providerConfigured: boolean }>('/insurance/policies'),
        api.get<{ items: PreAuth[] }>('/insurance/pre-auths'),
        api.get<{ items: Claim[] }>('/insurance/claims'),
      ])
      setPolicies(p.items || [])
      setProviderConfigured(Boolean(p.providerConfigured))
      setPreAuths(pa.items || [])
      setClaims(cl.items || [])
      setUnavailable(false)
    } catch {
      // 503 SCHEMA_PENDING until the integrator migrates — honest state.
      setUnavailable(true)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const rupeesToPaise = (v: string) => Math.round(Number(v) * 100)

  const addPolicy = async () => {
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
    } catch (e: any) {
      toast.error(e.message || t('insurance.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  const checkEligibility = async (id: string) => {
    setBusy(`elig-${id}`)
    try {
      const r = await api.post<{ eligibilityStatus: string }>(`/insurance/policies/${id}/eligibility`, {})
      toast.success(t(`insurance.eligibility.${r.eligibilityStatus}`))
      await load()
    } catch (e: any) {
      toast.error(e.message || t('insurance.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  const cancelPolicy = async (id: string) => {
    if (!window.confirm(t('insurance.cancelPolicyConfirm'))) return
    setBusy(`cancel-${id}`)
    try {
      await api.del(`/insurance/policies/${id}`)
      await load()
    } catch (e: any) {
      toast.error(e.message || t('insurance.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  const createPreAuth = async () => {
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
    } catch (e: any) {
      toast.error(e.message || t('insurance.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  const createClaim = async () => {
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
    } catch (e: any) {
      toast.error(e.message || t('insurance.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  const submit = async (kind: 'pre-auths' | 'claims', id: string) => {
    setBusy(`submit-${id}`)
    try {
      await api.post(`/insurance/${kind}/${id}/submit`, {})
      toast.success(t('insurance.submittedNote'))
      await load()
    } catch (e: any) {
      // 503 INSURANCE_NOT_CONFIGURED / DOCUMENTS_INCOMPLETE — honest
      // server message, record stays DRAFT.
      toast.error(e.message || t('insurance.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  const uploadDocument = async (claimId: string, file: File | null) => {
    if (!file) return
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
    } catch (e: any) {
      toast.error(e.message || t('insurance.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  if (loading) {
    return (
      <Card><CardContent className="p-4 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {t('insurance.loading')}
      </CardContent></Card>
    )
  }

  if (unavailable) {
    return (
      <Card><CardContent className="p-4 space-y-1">
        <h2 className="text-base font-semibold flex items-center gap-2">
          <Umbrella className="h-4 w-4" /> {t('insurance.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('insurance.unavailable')}</p>
      </CardContent></Card>
    )
  }

  const statusBadge = (status: string) => (
    <Badge variant={status === 'APPROVED' || status === 'SETTLED' ? 'default'
      : status === 'REJECTED' || status === 'CANCELLED' ? 'destructive' : 'secondary'}>
      {t(`insurance.status.${status}`)}
    </Badge>
  )

  const policyOptions = policies
    .filter((p) => p.status === 'ACTIVE')
    .map((p) => (
      <option key={p.id} value={p.id}>{p.insurerName} {p.policyNumberMasked}</option>
    ))

  return (
    <Card>
      <CardContent className="p-4 space-y-5">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Umbrella className="h-4 w-4" /> {t('insurance.title')}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">{t('insurance.subtitle')}</p>
          {!providerConfigured && (
            <p className="text-xs text-muted-foreground mt-1">{t('insurance.providerOff')}</p>
          )}
        </div>

        {/* Policies */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">{t('insurance.policiesTitle')}</h3>
            <Button size="sm" variant="outline" onClick={() => setShowPolicyForm(!showPolicyForm)}>
              <Plus className="h-4 w-4 mr-1" /> {t('insurance.addPolicy')}
            </Button>
          </div>
          {policies.length === 0 && !showPolicyForm && (
            <p className="text-xs text-muted-foreground">{t('insurance.noPolicies')}</p>
          )}
          {policies.map((p) => (
            <div key={p.id} className="border rounded-lg p-3 space-y-1 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.insurerName}</span>
                <span className="font-mono text-xs">{p.policyNumberMasked}</span>
                <Badge variant="secondary">{t(`insurance.policyStatus.${p.status}`)}</Badge>
                <Badge variant="outline">{t(`insurance.verification.${p.verificationStatus}`)}</Badge>
                <Badge variant="outline">{t(`insurance.eligibility.${p.eligibilityStatus}`)}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {p.planName ? `${p.planName} · ` : ''}
                {p.sumInsuredPaise != null ? `${t('insurance.sumInsured')}: ${formatINR(p.sumInsuredPaise)} · ` : ''}
                {t('insurance.validTo')}: {new Date(p.validTo).toLocaleDateString()}
              </p>
              {p.status === 'ACTIVE' && (
                <div className="flex gap-2 pt-1">
                  <Button size="sm" variant="outline" disabled={busy === `elig-${p.id}`}
                    onClick={() => checkEligibility(p.id)}>
                    {busy === `elig-${p.id}` && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                    {t('insurance.eligibilityButton')}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy === `cancel-${p.id}`}
                    onClick={() => cancelPolicy(p.id)}>
                    <Trash2 className="h-4 w-4 mr-1" /> {t('insurance.cancelPolicy')}
                  </Button>
                </div>
              )}
            </div>
          ))}
          {showPolicyForm && (
            <div className="grid gap-3 border rounded-lg p-3">
              <div className="grid gap-1.5">
                <Label htmlFor="ins-name">{t('insurance.insurerName')}</Label>
                <Input id="ins-name" value={policyForm.insurerName}
                  onChange={(e) => setPolicyForm({ ...policyForm, insurerName: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ins-number">{t('insurance.policyNumber')}</Label>
                <Input id="ins-number" autoComplete="off" value={policyForm.policyNumber}
                  onChange={(e) => setPolicyForm({ ...policyForm, policyNumber: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="ins-from">{t('insurance.validFrom')}</Label>
                  <Input id="ins-from" type="date" value={policyForm.validFrom}
                    onChange={(e) => setPolicyForm({ ...policyForm, validFrom: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ins-to">{t('insurance.validTo')}</Label>
                  <Input id="ins-to" type="date" value={policyForm.validTo}
                    onChange={(e) => setPolicyForm({ ...policyForm, validTo: e.target.value })} />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ins-sum">{t('insurance.sumInsuredRupees')}</Label>
                <Input id="ins-sum" inputMode="numeric" value={policyForm.sumInsuredRupees}
                  onChange={(e) => setPolicyForm({ ...policyForm, sumInsuredRupees: e.target.value })} />
              </div>
              <Button size="sm" className="justify-self-start" disabled={busy === 'policy'} onClick={addPolicy}>
                {busy === 'policy' && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                {t('insurance.savePolicy')}
              </Button>
            </div>
          )}
        </section>

        {/* Pre-auths */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">{t('insurance.preAuthsTitle')}</h3>
            <Button size="sm" variant="outline" disabled={policies.length === 0}
              onClick={() => setShowPreAuthForm(!showPreAuthForm)}>
              <Plus className="h-4 w-4 mr-1" /> {t('insurance.newPreAuth')}
            </Button>
          </div>
          {preAuths.length === 0 && !showPreAuthForm && (
            <p className="text-xs text-muted-foreground">{t('insurance.noPreAuths')}</p>
          )}
          {preAuths.map((p) => (
            <div key={p.id} className="border rounded-lg p-3 space-y-1 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.insurerName || ''}</span>
                {statusBadge(p.status)}
                <span className="text-xs text-muted-foreground">{t(`insurance.service.${p.serviceType}`)}</span>
              </div>
              <p className="text-xs text-muted-foreground">{p.treatmentSummary}</p>
              <p className="text-xs text-muted-foreground">
                {t('insurance.estimatedAmount')}: {formatINR(p.estimatedAmountPaise)}
                {p.approvedAmountPaise != null &&
                  ` · ${t('insurance.approvedAmount')}: ${formatINR(p.approvedAmountPaise)}`}
                {p.insurerRef && ` · ${t('insurance.insurerRef')}: ${p.insurerRef}`}
              </p>
              {p.queryText && <p className="text-xs">{t('insurance.queryLabel')}: {p.queryText}</p>}
              {p.rejectionReason && <p className="text-xs">{t('insurance.rejectionLabel')}: {p.rejectionReason}</p>}
              {(p.status === 'DRAFT' || p.status === 'QUERIED') && (
                <Button size="sm" className="mt-1" disabled={busy === `submit-${p.id}`}
                  onClick={() => submit('pre-auths', p.id)}>
                  <Send className="h-4 w-4 mr-1" /> {t('insurance.submitButton')}
                </Button>
              )}
            </div>
          ))}
          {showPreAuthForm && (
            <div className="grid gap-3 border rounded-lg p-3">
              <div className="grid gap-1.5">
                <Label htmlFor="pa-policy">{t('insurance.selectPolicy')}</Label>
                <select id="pa-policy" className={selectClass} value={preAuthForm.policyId}
                  onChange={(e) => setPreAuthForm({ ...preAuthForm, policyId: e.target.value })}>
                  {policyOptions}
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pa-service">{t('insurance.serviceType')}</Label>
                <select id="pa-service" className={selectClass} value={preAuthForm.serviceType}
                  onChange={(e) => setPreAuthForm({ ...preAuthForm, serviceType: e.target.value })}>
                  {SERVICE_TYPES.map((s) => (
                    <option key={s} value={s}>{t(`insurance.service.${s}`)}</option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pa-summary">{t('insurance.treatmentSummary')}</Label>
                <Input id="pa-summary" value={preAuthForm.treatmentSummary}
                  onChange={(e) => setPreAuthForm({ ...preAuthForm, treatmentSummary: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pa-amount">{t('insurance.estimatedRupees')}</Label>
                <Input id="pa-amount" inputMode="numeric" value={preAuthForm.estimatedRupees}
                  onChange={(e) => setPreAuthForm({ ...preAuthForm, estimatedRupees: e.target.value })} />
              </div>
              <Button size="sm" className="justify-self-start" disabled={busy === 'preauth'} onClick={createPreAuth}>
                {busy === 'preauth' && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                {t('insurance.createDraft')}
              </Button>
            </div>
          )}
        </section>

        {/* Claims */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">{t('insurance.claimsTitle')}</h3>
            <Button size="sm" variant="outline" disabled={policies.length === 0}
              onClick={() => setShowClaimForm(!showClaimForm)}>
              <Plus className="h-4 w-4 mr-1" /> {t('insurance.newClaim')}
            </Button>
          </div>
          {claims.length === 0 && !showClaimForm && (
            <p className="text-xs text-muted-foreground">{t('insurance.noClaims')}</p>
          )}
          {claims.map((c) => (
            <div key={c.id} className="border rounded-lg p-3 space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{c.insurerName || ''}</span>
                {statusBadge(c.status)}
                <span className="text-xs text-muted-foreground">
                  {t(`insurance.claimType.${c.claimType}`)} · {t(`insurance.service.${c.serviceType}`)}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('insurance.claimedAmount')}: {formatINR(c.claimedAmountPaise)}
                {c.approvedAmountPaise != null &&
                  ` · ${t('insurance.approvedAmount')}: ${formatINR(c.approvedAmountPaise)}`}
                {c.insurerClaimRef && ` · ${t('insurance.insurerRef')}: ${c.insurerClaimRef}`}
              </p>
              {c.queryText && <p className="text-xs">{t('insurance.queryLabel')}: {c.queryText}</p>}
              {c.rejectionReason && <p className="text-xs">{t('insurance.rejectionLabel')}: {c.rejectionReason}</p>}

              <div>
                <p className="text-xs font-medium">{t('insurance.checklistTitle')}</p>
                <ul className="mt-1 space-y-0.5">
                  {c.checklist.required.map((d) => {
                    const present = !c.checklist.missing.includes(d)
                    return (
                      <li key={d} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {present
                          ? <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                          : <Circle className="h-3.5 w-3.5" />}
                        {t(`insurance.docType.${d}`)}
                      </li>
                    )
                  })}
                </ul>
              </div>

              {c.status === 'DRAFT' && (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="grid gap-1">
                    <Label htmlFor={`doc-type-${c.id}`} className="text-xs">{t('insurance.docTypeLabel')}</Label>
                    <select id={`doc-type-${c.id}`} className={selectClass}
                      value={uploadDocType[c.id] || 'INVOICE_BILL'}
                      onChange={(e) => setUploadDocType({ ...uploadDocType, [c.id]: e.target.value })}>
                      {DOC_TYPES.map((d) => (
                        <option key={d} value={d}>{t(`insurance.docType.${d}`)}</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor={`doc-file-${c.id}`} className="text-xs">{t('insurance.chooseFile')}</Label>
                    <Input id={`doc-file-${c.id}`} type="file" accept=".pdf,image/*"
                      disabled={busy === `upload-${c.id}`}
                      onChange={(e) => uploadDocument(c.id, e.target.files?.[0] ?? null)} />
                  </div>
                  <Button size="sm" disabled={busy === `submit-${c.id}` || !c.checklist.complete}
                    onClick={() => submit('claims', c.id)}>
                    <Send className="h-4 w-4 mr-1" /> {t('insurance.submitButton')}
                  </Button>
                  {!c.checklist.complete && (
                    <p className="text-xs text-muted-foreground w-full">{t('insurance.missingDocs')}</p>
                  )}
                </div>
              )}
              {c.documents.length > 0 && (
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Upload className="h-3.5 w-3.5" />
                  {c.documents.map((d) => d.fileName).join(', ')}
                </p>
              )}
            </div>
          ))}
          {showClaimForm && (
            <div className="grid gap-3 border rounded-lg p-3">
              <div className="grid gap-1.5">
                <Label htmlFor="cl-policy">{t('insurance.selectPolicy')}</Label>
                <select id="cl-policy" className={selectClass} value={claimForm.policyId}
                  onChange={(e) => setClaimForm({ ...claimForm, policyId: e.target.value })}>
                  {policyOptions}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="cl-type">{t('insurance.claimTypeLabel')}</Label>
                  <select id="cl-type" className={selectClass} value={claimForm.claimType}
                    onChange={(e) => setClaimForm({ ...claimForm, claimType: e.target.value })}>
                    <option value="REIMBURSEMENT">{t('insurance.claimType.REIMBURSEMENT')}</option>
                    <option value="CASHLESS">{t('insurance.claimType.CASHLESS')}</option>
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="cl-service">{t('insurance.serviceType')}</Label>
                  <select id="cl-service" className={selectClass} value={claimForm.serviceType}
                    onChange={(e) => setClaimForm({ ...claimForm, serviceType: e.target.value })}>
                    {SERVICE_TYPES.map((s) => (
                      <option key={s} value={s}>{t(`insurance.service.${s}`)}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="cl-amount">{t('insurance.claimedRupees')}</Label>
                <Input id="cl-amount" inputMode="numeric" value={claimForm.claimedRupees}
                  onChange={(e) => setClaimForm({ ...claimForm, claimedRupees: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="cl-desc">{t('insurance.description')}</Label>
                <Input id="cl-desc" value={claimForm.description}
                  onChange={(e) => setClaimForm({ ...claimForm, description: e.target.value })} />
              </div>
              <Button size="sm" className="justify-self-start" disabled={busy === 'claim'} onClick={createClaim}>
                {busy === 'claim' && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                {t('insurance.createDraft')}
              </Button>
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  )
}
