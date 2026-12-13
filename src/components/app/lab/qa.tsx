'use client'

// Lab QA panel (180-day Partition B): daily QC logging per test,
// TAT/QC/rejection dashboard stats, NABL accreditation state, and —
// when an orderId is given — sample rejection, report amendment and
// the result-release pre-flight check for that order. Release is
// blocked server-side when QC failed/absent; this UI surfaces that
// honestly instead of hiding it.

import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { FlaskConical, ShieldCheck, AlertTriangle, Loader2, RefreshCw } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmptyState, LoadingState } from '@/components/app/common/states'
import { api } from '@/lib/api-client'
import { fetchLabOrders } from './lab-api'
import { SAMPLE_REJECTION_REASONS, REPORT_AMENDMENT_REASONS } from '@/lib/lab-qa'
import { toast } from 'sonner'

interface QaStats {
  windowDays: number
  tatTargetHours: number
  ordersInWindow: number
  tat: {
    sampleSize: number
    medianMinutes: number | null
    p90Minutes: number | null
    withinTargetPct: number | null
    breachedCount: number
    inProgressBreachedCount: number
  }
  qc: { available: boolean; todayPass: number; todayFail: number; testsWithQcToday: number }
  rejections: { available: boolean; count: number }
  accreditation: { state: string; badgeVerified: boolean; validUntil: string | null }
}

interface LabTestOption { id: string; name: string }

function fmtMinutes(m: number | null): string {
  if (m == null) return '—'
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}

export function LabQa({ orderId }: { orderId?: string }) {
  const t = useT()
  const [stats, setStats] = React.useState<QaStats | null>(null)
  const [tests, setTests] = React.useState<LabTestOption[]>([])
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState(false)
  const [qcForm, setQcForm] = React.useState({ testId: '', analyserId: '', result: 'PASS', correctiveAction: '' })
  const [rejectForm, setRejectForm] = React.useState({ reason: 'HAEMOLYSED', note: '' })
  const [amendForm, setAmendForm] = React.useState({ reason: 'RESULT_CORRECTION', note: '' })
  const [amendFile, setAmendFile] = React.useState<File | null>(null)
  const [releaseCheck, setReleaseCheck] = React.useState<{ releaseAllowed: boolean; reasons: string[] } | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const [statsData, orders] = await Promise.all([
        api.get<QaStats>('/lab/qa/stats?days=30').catch(() => null),
        fetchLabOrders().catch(() => null),
      ])
      setStats(statsData)
      const labId = orders?.lab?.id
      if (labId) {
        const data = await api.get<{ items: LabTestOption[] }>(`/labs/${labId}/tests?includeInactive=true`)
          .catch(() => ({ items: [] as LabTestOption[] }))
        setTests(data.items || [])
        if (data.items?.length) {
          setQcForm((f) => ({ ...f, testId: f.testId || data.items[0].id }))
        }
      }
      if (orderId) {
        setReleaseCheck(await api.get(`/lab/qa/orders/${orderId}/release-check`).catch(() => null))
      }
    } finally {
      setLoading(false)
    }
  }, [orderId])

  React.useEffect(() => { load() }, [load])

  const submitQc = async () => {
    if (!qcForm.testId) return toast.error(t('labQa.testRequired'))
    setBusy(true)
    try {
      await api.post('/lab/qa/qc-logs', {
        testId: qcForm.testId,
        analyserId: qcForm.analyserId.trim() || null,
        result: qcForm.result,
        correctiveAction: qcForm.correctiveAction.trim() || null,
      })
      toast.success(qcForm.result === 'FAIL' ? t('labQa.qcFailLogged') : t('labQa.qcLogged'))
      setQcForm((f) => ({ ...f, correctiveAction: '' }))
      load()
    } catch (e: any) {
      toast.error(e.message || t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  const submitRejection = async () => {
    if (!orderId) return
    setBusy(true)
    try {
      await api.post(`/lab/qa/orders/${orderId}/sample-rejection`, {
        reason: rejectForm.reason,
        note: rejectForm.note.trim() || null,
      })
      toast.success(t('labQa.sampleRejected'))
      load()
    } catch (e: any) {
      toast.error(e.message || t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  const submitAmendment = async () => {
    if (!orderId) return
    if (!amendFile) return toast.error(t('labQa.amendFileRequired'))
    setBusy(true)
    try {
      const form = new FormData()
      form.append('file', amendFile)
      form.append('reason', amendForm.reason)
      if (amendForm.note.trim()) form.append('note', amendForm.note.trim())
      const res = await fetch(`/api/v1/lab/qa/orders/${orderId}/amendments`, {
        method: 'POST', body: form, credentials: 'same-origin',
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json?.error?.message || 'Amendment failed')
      toast.success(t('labQa.reportAmended', { version: json.data?.version ?? '' }))
      setAmendFile(null)
      load()
    } catch (e: any) {
      toast.error(e.message || t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <LoadingState />

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" /> {t('labQa.title')}
            </span>
            <Button variant="ghost" size="sm" onClick={load} aria-label={t('common.refresh')}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {!stats ? (
            <EmptyState title={t('labQa.statsUnavailable')} />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {stats.accreditation.badgeVerified
                  ? <Badge>{t('labQa.nablVerified')}</Badge>
                  : <Badge variant="outline">{t('labQa.nablState', { state: stats.accreditation.state })}</Badge>}
                {stats.accreditation.state === 'EXPIRED' && (
                  <Badge variant="destructive">{t('labQa.nablExpiredBookingsBlocked')}</Badge>
                )}
                {stats.accreditation.state === 'EXPIRING_SOON' && (
                  <Badge variant="secondary">{t('labQa.nablExpiringSoon')}</Badge>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div>
                  <p className="text-muted-foreground">{t('labQa.tatMedian')}</p>
                  <p className="text-lg font-semibold">{fmtMinutes(stats.tat.medianMinutes)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t('labQa.tatP90')}</p>
                  <p className="text-lg font-semibold">{fmtMinutes(stats.tat.p90Minutes)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">
                    {t('labQa.tatWithinTarget', { hours: stats.tatTargetHours })}
                  </p>
                  <p className="text-lg font-semibold">
                    {stats.tat.withinTargetPct == null ? '—' : `${stats.tat.withinTargetPct}%`}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t('labQa.tatBreaches')}</p>
                  <p className="text-lg font-semibold">
                    {stats.tat.breachedCount + stats.tat.inProgressBreachedCount}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                {stats.qc.available
                  ? t('labQa.qcToday', {
                      pass: stats.qc.todayPass, fail: stats.qc.todayFail,
                      tests: stats.qc.testsWithQcToday,
                    })
                  : t('labQa.qcUnavailable')}
                {' · '}
                {stats.rejections.available
                  ? t('labQa.rejectionsWindow', { count: stats.rejections.count, days: stats.windowDays })
                  : t('labQa.rejectionsUnavailable')}
              </p>
            </>
          )}

          {orderId && releaseCheck && (
            <div className={`rounded-lg border p-3 text-sm ${releaseCheck.releaseAllowed ? '' : 'border-destructive/50'}`}>
              <p className="flex items-center gap-2 font-medium">
                {releaseCheck.releaseAllowed
                  ? <ShieldCheck className="h-4 w-4" />
                  : <AlertTriangle className="h-4 w-4" />}
                {releaseCheck.releaseAllowed ? t('labQa.releaseAllowed') : t('labQa.releaseBlocked')}
              </p>
              {releaseCheck.reasons.map((r) => (
                <p key={r} className="mt-1 text-muted-foreground">{r}</p>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5" /> {t('labQa.dailyQc')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="qa-test">{t('labQa.test')}</Label>
              <select id="qa-test" className="min-h-12 w-full rounded-md border bg-transparent px-3 text-base"
                value={qcForm.testId}
                onChange={(e) => setQcForm((f) => ({ ...f, testId: e.target.value }))}>
                {tests.map((test) => (
                  <option key={test.id} value={test.id}>{test.name}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="qa-result">{t('labQa.qcResult')}</Label>
              <select id="qa-result" className="min-h-12 w-full rounded-md border bg-transparent px-3 text-base"
                value={qcForm.result}
                onChange={(e) => setQcForm((f) => ({ ...f, result: e.target.value }))}>
                <option value="PASS">PASS</option>
                <option value="FAIL">FAIL</option>
              </select>
            </div>
            <div>
              <Label htmlFor="qa-analyser">{t('labQa.analyserId')}</Label>
              <Input id="qa-analyser" value={qcForm.analyserId} className="min-h-12"
                onChange={(e) => setQcForm((f) => ({ ...f, analyserId: e.target.value }))} />
            </div>
            <div>
              <Label htmlFor="qa-corrective">{t('labQa.correctiveAction')}</Label>
              <Input id="qa-corrective" value={qcForm.correctiveAction} className="min-h-12"
                onChange={(e) => setQcForm((f) => ({ ...f, correctiveAction: e.target.value }))} />
            </div>
          </div>
          <Button onClick={submitQc} disabled={busy} className="min-h-12 w-full">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
            {t('labQa.logQc')}
          </Button>
          <p className="text-[13px] text-muted-foreground">{t('labQa.qcGateHint')}</p>
        </CardContent>
      </Card>

      {orderId && (
        <>
          <Card>
            <CardHeader><CardTitle>{t('labQa.rejectSample')}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="qa-reject-reason">{t('labQa.rejectionReason')}</Label>
                  <select id="qa-reject-reason" className="min-h-12 w-full rounded-md border bg-transparent px-3 text-base"
                    value={rejectForm.reason}
                    onChange={(e) => setRejectForm((f) => ({ ...f, reason: e.target.value }))}>
                    {SAMPLE_REJECTION_REASONS.map((r) => (
                      <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="qa-reject-note">{t('labQa.note')}</Label>
                  <Input id="qa-reject-note" value={rejectForm.note} className="min-h-12"
                    onChange={(e) => setRejectForm((f) => ({ ...f, note: e.target.value }))} />
                </div>
              </div>
              <Button onClick={submitRejection} disabled={busy} variant="destructive" className="min-h-12 w-full">
                {t('labQa.rejectAndRecollect')}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t('labQa.amendReport')}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">{t('labQa.amendHint')}</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="qa-amend-reason">{t('labQa.amendmentReason')}</Label>
                  <select id="qa-amend-reason" className="min-h-12 w-full rounded-md border bg-transparent px-3 text-base"
                    value={amendForm.reason}
                    onChange={(e) => setAmendForm((f) => ({ ...f, reason: e.target.value }))}>
                    {REPORT_AMENDMENT_REASONS.map((r) => (
                      <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="qa-amend-file">{t('labQa.amendedFile')}</Label>
                  <Input id="qa-amend-file" type="file" accept=".pdf,image/*" className="min-h-12"
                    onChange={(e) => setAmendFile(e.target.files?.[0] ?? null)} />
                </div>
                <div className="col-span-2">
                  <Label htmlFor="qa-amend-note">{t('labQa.note')}</Label>
                  <Input id="qa-amend-note" value={amendForm.note} className="min-h-12"
                    onChange={(e) => setAmendForm((f) => ({ ...f, note: e.target.value }))} />
                </div>
              </div>
              <Button onClick={submitAmendment} disabled={busy} variant="secondary" className="min-h-12 w-full">
                {t('labQa.amendAndNotify')}
              </Button>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
