'use client'

// Lab QA panel (180-day Partition B): daily QC logging per test,
// TAT/QC/rejection dashboard stats, NABL accreditation state, and —
// when an orderId is given — sample rejection, report amendment and
// the result-release pre-flight check for that order. Release is
// blocked server-side when QC failed/absent; this UI surfaces that
// honestly instead of hiding it. The release gate below is designed
// to be unmistakable: allowed and blocked read differently at a glance
// and in words, never by colour alone.

import * as React from 'react'
import {
  Award, ChevronDown, FlaskConical, Loader2, ShieldCheck, TriangleAlert, XCircle,
} from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { LoadingState } from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { api } from '@/lib/api-client'
import { fetchLabOrders } from './lab-api'
import { SAMPLE_REJECTION_REASONS, REPORT_AMENDMENT_REASONS } from '@/lib/lab-qa'
import { toast } from 'sonner'
import {
  Field, RefreshPill, VerdictStamp, cardClass, focusRing, inputClass, safeNum, useInFlightGuard,
} from './lab-ui'
import { ProgressRing } from '@/components/design/progress-ring'
import { Segmented } from '@/components/design/segmented'
import { EmptyArt } from '@/components/design/empty-art'
import { StatHero } from '@/components/design/stat-hero'
import { friendlyError } from '@/lib/friendly-error'
import { fileProblem } from '@/components/app/common/validate'
import { fmtDate } from '@/components/app/common/format-date'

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
  if (m == null || !Number.isFinite(Number(m)) || Number(m) < 0) return '—'
  const mins = Math.round(Number(m))
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`
}
const pct = (v: number | null | undefined) =>
  v == null || !Number.isFinite(Number(v)) ? null : Math.min(100, Math.max(0, Math.round(Number(v))))

const selectClass = `${inputClass} appearance-none pe-10`

export function LabQa({ orderId, orderOnly = false }: { orderId?: string; orderOnly?: boolean }) {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const [stats, setStats] = React.useState<QaStats | null>(null)
  const [tests, setTests] = React.useState<LabTestOption[]>([])
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState<string | null>(null)
  const guard = useInFlightGuard()
  const amendFileRef = React.useRef<HTMLInputElement>(null)
  const [qcForm, setQcForm] = React.useState({ testId: '', analyserId: '', result: 'PASS', correctiveAction: '' })
  const [rejectForm, setRejectForm] = React.useState({ reason: 'HAEMOLYSED', note: '' })
  const [amendForm, setAmendForm] = React.useState({ reason: 'RESULT_CORRECTION', note: '' })
  const [amendFile, setAmendFile] = React.useState<File | null>(null)
  const [releaseCheck, setReleaseCheck] = React.useState<{ releaseAllowed: boolean; reasons: string[] } | null>(null)

  const load = React.useCallback(async () => {
    if (!guard.acquire('load')) return
    setLoading(true)
    try {
      const [statsData, orders] = await Promise.all([
        api.get<QaStats>('/lab/qa/stats?days=30').then((d) => (d && d.tat && d.qc && d.rejections && d.accreditation ? d : null)).catch(() => null),
        fetchLabOrders().catch(() => null),
      ])
      setStats(statsData)
      const labId = orders?.lab?.id
      if (labId) {
        const data = await api.get<{ items: LabTestOption[] }>(`/labs/${labId}/tests?includeInactive=true`)
          .catch(() => ({ items: [] as LabTestOption[] }))
        setTests((data.items || []).filter(Boolean))
        if (data.items?.length) {
          setQcForm((f) => ({ ...f, testId: f.testId || data.items[0].id }))
        }
      }
      if (orderId) {
        setReleaseCheck(await api.get<any>(`/lab/qa/orders/${encodeURIComponent(orderId)}/release-check`).then((d) => (d ? { releaseAllowed: Boolean(d.releaseAllowed), reasons: Array.isArray(d.reasons) ? d.reasons.map(String) : [] } : null)).catch(() => null))
      }
    } finally {
      guard.release('load')
      setLoading(false)
    }
  }, [orderId, guard])

  React.useEffect(() => { load() }, [load])

  const submitQc = async () => {
    if (!qcForm.testId) return toast.error(t('labQa.testRequired'))
    if (qcForm.result === 'FAIL' && qcForm.correctiveAction.trim().length < 3) {
      document.getElementById('qa-corrective')?.focus()
      return toast.error(t('labQa.correctiveAction'))
    }
    if (!guard.acquire('qc')) return
    setBusy('qc')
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
    } catch (e) {
      toast.error(friendlyError(e, t('common.error')))
    } finally {
      guard.release('qc')
      setBusy(null)
    }
  }

  const submitRejection = async () => {
    if (!orderId || !guard.acquire('reject')) return
    try {
    if (!await confirm(`${t('labQa.rejectAndRecollect')} — ${t(`prov2.lab.rejectReason.${rejectForm.reason}`)}?`, { destructive: true })) return
    setBusy('reject')
    try {
      await api.post(`/lab/qa/orders/${encodeURIComponent(orderId)}/sample-rejection`, {
        reason: rejectForm.reason,
        note: rejectForm.note.trim() || null,
      })
      toast.success(t('labQa.sampleRejected'))
      load()
    } catch (e) {
      toast.error(friendlyError(e, t('common.error')))
    } finally {
      guard.release('reject')
      setBusy(null)
    }
    } finally { guard.release('reject') }
  }

  const submitAmendment = async () => {
    if (!orderId) return
    if (!amendFile) { document.getElementById('qa-amend-file')?.focus(); return toast.error(t('labQa.amendFileRequired')) }
    if (fileProblem(amendFile, { kinds: ['pdf','image'] })) {
      return toast.error(t('common.error'))
    }
    if (amendForm.note.trim().length < 3) { document.getElementById('qa-amend-note')?.focus(); return toast.error(t('labQa.amendmentReason')) }
    if (!guard.acquire('amend')) return
    try {
    if (!await confirm(`${t('labQa.reportAmended', { version: '' })} — ${amendFile.name}?`)) return
    setBusy('amend')
    try {
      const form = new FormData()
      form.append('file', amendFile)
      form.append('reason', amendForm.reason)
      if (amendForm.note.trim()) form.append('note', amendForm.note.trim())
      const res = await fetch(`/api/v1/lab/qa/orders/${encodeURIComponent(orderId)}/amendments`, {
        method: 'POST', body: form, credentials: 'same-origin',
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json?.error?.message || t('pro3.lab.amendmentError'))
      toast.success(t('labQa.reportAmended', { version: json.data?.version ?? '' }))
      setAmendFile(null)
      setAmendForm((f) => ({ ...f, note: '' }))
      if (amendFileRef.current) amendFileRef.current.value = ''
      load()
    } catch (e) {
      toast.error(friendlyError(e, t('common.error')))
    } finally {
      guard.release('amend')
      setBusy(null)
    }
    } finally { guard.release('amend') }
  }

  if (loading && !stats) return <LoadingState label={t('common.loading')} showLabel rows={2} />

  const tatStats = stats
    ? [
        { label: t('labQa.tatMedian'), value: fmtMinutes(stats.tat.medianMinutes) },
        { label: t('labQa.tatP90'), value: fmtMinutes(stats.tat.p90Minutes) },
        {
          label: t('labQa.tatWithinTarget', { hours: stats.tatTargetHours }),
          value: pct(stats.tat.withinTargetPct) == null ? '—' : `${pct(stats.tat.withinTargetPct)}%`,
        },
        {
          label: t('labQa.tatBreaches'),
          value: String(safeNum(stats.tat.breachedCount) + safeNum(stats.tat.inProgressBreachedCount)),
        },
      ]
    : []

  return (
    <div className="space-y-5 text-sw-ink">
      {confirmDialog}
      {/* Accreditation + TAT/QC ledger (dashboard only; per-order view
          shows release gate + rejection + amendment for that order) */}
      {!orderOnly && (
      <section className={cardClass} aria-labelledby="lab-qa-title">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Eyebrow>{t('pro3.lab.eyebrowQuality')}</Eyebrow>
            <h2
              id="lab-qa-title"
              className="mt-1.5 flex items-center gap-2 text-2xl font-bold tracking-tight text-sw-forest"
            >
              <ShieldCheck className="h-6 w-6 text-sw-olive" aria-hidden="true" />
              {t('labQa.title')}
            </h2>
          </div>
          <RefreshPill label={t('common.refresh')} onClick={load} busy={loading} />
        </div>

        {!stats ? (
          <div className="mt-4">
            <EmptyArt kind="shield" title={t('labQa.statsUnavailable')} sub={t('v6.lab.qaUnavailableSub')} action={<button type="button" onClick={load} disabled={loading} className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage disabled:opacity-50">{t('common.retry')}</button>} />
          </div>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {stats.accreditation.badgeVerified ? (
                <Sticker tone="lime">
                  <Award className="h-4 w-4" aria-hidden="true" />
                  {t('labQa.nablVerified')}
                </Sticker>
              ) : (
                <Sticker tone="cream">
                  {t('labQa.nablState', { state: stats.accreditation.state === 'EXPIRED' ? t('labQa.nablExpiredBookingsBlocked') : stats.accreditation.state === 'EXPIRING_SOON' ? t('labQa.nablExpiringSoon') : stats.accreditation.state })}
                </Sticker>
              )}
              {stats.accreditation.state === 'EXPIRED' && (
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-destructive px-3.5 py-1.5 text-sm font-bold text-destructive-foreground">
                  <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                  {t('labQa.nablExpiredBookingsBlocked')}
                </span>
              )}
              {stats.accreditation.state === 'EXPIRING_SOON' && (
                <Sticker>{t('labQa.nablExpiringSoon')}</Sticker>
              )}
              {stats.accreditation.validUntil && (
                <span className="text-sm text-sw-muted">
                  {t('pro3.lab.validUntil', {
                    date: fmtDate(stats.accreditation.validUntil),
                  })}
                </span>
              )}
            </div>

            <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-sw-hairline pt-5 lg:grid-cols-4">
              {tatStats.map((s) => (
                <div key={s.label} className="min-w-0">
                  <dt className="text-sm font-bold text-sw-muted">{s.label}</dt>
                  <dd className="mt-1 text-3xl font-bold tracking-tight text-sw-forest tabular-nums">
                    {s.value}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="mt-6 grid items-center gap-5 border-t border-sw-hairline pt-5 lg:grid-cols-[auto_minmax(0,1fr)]">
              {pct(stats.tat.withinTargetPct) != null ? (
                <div className="flex items-center gap-4">
                  <ProgressRing
                    value={pct(stats.tat.withinTargetPct) ?? 0}
                    label={`${pct(stats.tat.withinTargetPct)}%`}
                    sub={t('v6.lab.tatRingSub', { hours: stats.tatTargetHours })}
                  />
                  <p className="max-w-[240px] text-base leading-relaxed text-sw-muted">
                    {t('prov2.lab.tatBarCaption', { pct: pct(stats.tat.withinTargetPct) ?? 0, hours: safeNum(stats.tatTargetHours) })}
                  </p>
                </div>
              ) : (
                <p className="text-base leading-relaxed text-sw-muted">{t('v6.lab.tatNoData')}</p>
              )}
              {stats.qc.available ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <VerdictStamp verdict="PASS" count={safeNum(stats.qc.todayPass)} label={t('prov2.lab.qcPass')} sub={t('v6.lab.qcPassSub', { tests: stats.qc.testsWithQcToday })} />
                  <VerdictStamp verdict="FAIL" count={safeNum(stats.qc.todayFail)} label={t('prov2.lab.qcFail')} sub={stats.qc.todayFail > 0 ? t('v6.lab.qcFailSub') : t('v6.lab.qcNoFailSub')} />
                </div>
              ) : (
                <p className="text-base leading-relaxed text-sw-muted">{t('labQa.qcUnavailable')}</p>
              )}
            </div>

            <div className="mt-5 grid gap-3 border-t border-sw-hairline pt-5 sm:grid-cols-2">
              <StatHero
                label={t('v6.lab.rejectionsLabel')}
                value={stats.rejections.available ? safeNum(stats.rejections.count) : '—'}
                sub={stats.rejections.available ? t('labQa.rejectionsWindow', { count: stats.rejections.count, days: stats.windowDays }) : t('labQa.rejectionsUnavailable')}
                tone={stats.rejections.available && stats.rejections.count > 0 ? 'cream' : 'mint'}
                icon={<TriangleAlert className="size-5" aria-hidden="true" />}
              />
              <StatHero
                label={t('v6.lab.ordersWindowLabel')}
                value={safeNum(stats.ordersInWindow)}
                sub={t('v6.lab.ordersWindowSub', { days: stats.windowDays })}
                tone="forest"
                icon={<FlaskConical className="size-5" aria-hidden="true" />}
              />
            </div>
          </>
        )}
      </section>
      )}

      {/* Release gate — the one panel that must never be misread */}
      {orderId && (
        releaseCheck ? (
          releaseCheck.releaseAllowed ? (
            <section
              role="status"
              aria-label={t('labQa.releaseAllowed')}
              className="rounded-card bg-sw-forest p-5 text-sw-cream sm:p-6"
            >
              <div className="flex items-start gap-4">
                <span className="flex size-16 shrink-0 -rotate-6 items-center justify-center rounded-full border-[3px] border-sw-lime bg-sw-lime text-sw-forest">
                  <ShieldCheck className="h-7 w-7" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <Eyebrow tone="lime">{t('pro3.lab.eyebrowReleaseGate')}</Eyebrow>
                  <h2 className="mt-1.5 text-2xl font-semibold tracking-tight">
                    {t('labQa.releaseAllowed')}
                  </h2>
                  <p className="mt-1.5 text-base leading-relaxed text-sw-cream/85">
                    {t('pro3.lab.releaseAllowedSub')}
                  </p>
                  {releaseCheck.reasons.length > 0 && (
                    <ul className="mt-3 space-y-1.5 text-base leading-relaxed text-sw-cream/85">
                      {releaseCheck.reasons.map((r, i) => (
                        <li key={`${i}-${r}`} className="flex items-start gap-2">
                          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          ) : (
            <section
              role="alert"
              aria-label={t('labQa.releaseBlocked')}
              className="rounded-card border-2 border-destructive bg-sw-card p-5 text-sw-ink sm:p-6"
            >
              <div className="flex items-start gap-4">
                <span className="flex size-16 shrink-0 -rotate-6 items-center justify-center rounded-full border-[3px] border-destructive bg-destructive text-destructive-foreground">
                  <XCircle className="h-7 w-7" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <Eyebrow>{t('pro3.lab.eyebrowReleaseGate')}</Eyebrow>
                  <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-destructive">
                    {t('labQa.releaseBlocked')}
                  </h2>
                  <p className="mt-1.5 text-base font-bold leading-relaxed text-sw-ink">
                    {t('pro3.lab.releaseBlockedSub')}
                  </p>
                  {releaseCheck.reasons.length > 0 && (
                    <ul className="mt-3 space-y-2 text-base leading-relaxed text-sw-muted">
                      {releaseCheck.reasons.map((r, i) => (
                        <li key={`${i}-${r}`} className="flex items-start gap-2">
                          <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          )
        ) : (
          <section
            role="status"
            className="flex items-start gap-4 rounded-card border border-sw-hairline bg-sw-card p-5 text-sw-ink sm:p-6"
          >
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
              <TriangleAlert className="h-7 w-7" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <Eyebrow>{t('pro3.lab.eyebrowReleaseGate')}</Eyebrow>
              <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-sw-forest">
                {t('pro3.lab.releaseCheckUnavailable')}
              </h2>
              <p className="mt-1.5 text-base leading-relaxed text-sw-muted">
                {t('pro3.lab.releaseCheckUnavailableSub')}
              </p>
            </div>
          </section>
        )
      )}

      {/* Daily QC log */}
      {!orderOnly && (
      <section className={cardClass} aria-labelledby="lab-qa-qc-title">
        <Eyebrow>{t('pro3.lab.eyebrowQuality')}</Eyebrow>
        <h2
          id="lab-qa-qc-title"
          className="mt-1.5 flex items-center gap-2 text-2xl font-bold tracking-tight text-sw-forest"
        >
          <FlaskConical className="h-6 w-6 text-sw-olive" aria-hidden="true" />
          {t('labQa.dailyQc')}
        </h2>
        <p className="mt-3 rounded-card bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-forest">
          {t('labQa.qcGateHint')}
        </p>

        <form onSubmit={(e) => { e.preventDefault(); void submitQc() }} noValidate>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field id="qa-test" label={t('labQa.test')}>
            <span className="relative block">
              <select
              id="qa-test"
              className={selectClass}
              value={qcForm.testId}
              onChange={(e) => setQcForm((f) => ({ ...f, testId: e.target.value }))}
            >
              {tests.length === 0 ? <option value="">{t('lab.noTests')}</option> : null}
              {tests.map((test) => (
                <option key={test.id} value={test.id}>{test.name || test.id}</option>
              ))}
            </select>
              <ChevronDown className="pointer-events-none absolute end-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-forest" aria-hidden="true" />
            </span>
          </Field>

          <div>
            <span id="qa-result-label" className="mb-1.5 block text-base font-bold text-sw-forest">
              {t('labQa.qcResult')}
            </span>
            <Segmented
              options={[
                { value: 'PASS', label: `✓ ${t('prov2.lab.qcPass')}` },
                { value: 'FAIL', label: `✕ ${t('prov2.lab.qcFail')}` },
              ]}
              value={qcForm.result}
              onChange={(result) => setQcForm((f) => ({ ...f, result }))}
            />
            <p aria-live="polite" className={`mt-2 text-base font-bold ${qcForm.result === 'FAIL' ? 'text-destructive' : 'text-sw-forest'}`}>
              {qcForm.result === 'FAIL' ? t('v6.lab.qcFailChosen') : t('v6.lab.qcPassChosen')}
            </p>
          </div>

          <Field id="qa-analyser" label={t('labQa.analyserId')}>
            <input
              id="qa-analyser"
              value={qcForm.analyserId}
              className={inputClass}
              onChange={(e) => setQcForm((f) => ({ ...f, analyserId: e.target.value }))}
            />
          </Field>
          <Field id="qa-corrective" label={t('labQa.correctiveAction')}>
            <input
              id="qa-corrective"
              value={qcForm.correctiveAction}
              className={inputClass}
              onChange={(e) => setQcForm((f) => ({ ...f, correctiveAction: e.target.value }))}
              aria-describedby={qcForm.result === 'FAIL' ? 'qa-corrective-hint' : undefined}
            />
            {qcForm.result === 'FAIL' && (
              <p id="qa-corrective-hint" className="mt-1.5 text-sm font-bold text-destructive">
                {t('pro3.lab.qcFailHint')}
              </p>
            )}
          </Field>
        </div>

        <button
          type="submit"
          disabled={busy !== null}
          aria-busy={busy === 'qc' || undefined}
          className={`mt-6 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-sw-forest px-8 text-lg font-bold text-sw-cream transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-forest-deep disabled:pointer-events-none disabled:opacity-50 sm:w-auto ${focusRing}`}
        >
          {busy === 'qc' ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          ) : (
            <FlaskConical className="h-5 w-5" aria-hidden="true" />
          )}
          {t('labQa.logQc')}
        </button>
        </form>
      </section>
      )}

      {orderId && (
        <>
          {/* Sample rejection */}
          <section className={cardClass} aria-labelledby="lab-qa-reject-title">
            <Eyebrow>{t('pro3.lab.eyebrowQuality')}</Eyebrow>
            <h2
              id="lab-qa-reject-title"
              className="mt-1.5 text-2xl font-bold tracking-tight text-sw-forest"
            >
              {t('labQa.rejectSample')}
            </h2>
            <p className="mt-1 text-base leading-relaxed text-sw-muted">
              {t('pro3.lab.rejectCaption')}
            </p>
            <form onSubmit={(e) => { e.preventDefault(); void submitRejection() }} noValidate>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field id="qa-reject-reason" label={t('labQa.rejectionReason')}>
            <span className="relative block">
              <select
                  id="qa-reject-reason"
                  className={selectClass}
                  value={rejectForm.reason}
                  onChange={(e) => setRejectForm((f) => ({ ...f, reason: e.target.value }))}
                >
                  {SAMPLE_REJECTION_REASONS.map((r) => (
                    <option key={r} value={r}>{t(`prov2.lab.rejectReason.${r}`)}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute end-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-forest" aria-hidden="true" />
              </span>
              </Field>
              <Field id="qa-reject-note" label={`${t('labQa.note')} (${t('common.optional')})`}>
                <input
                  id="qa-reject-note"
                  value={rejectForm.note}
                  className={inputClass}
                  onChange={(e) => setRejectForm((f) => ({ ...f, note: e.target.value }))}
                />
              </Field>
            </div>
            <button
              type="submit"
              disabled={busy !== null}
              aria-busy={busy === 'reject' || undefined}
              className={`mt-6 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-destructive px-8 text-lg font-bold text-destructive-foreground transition-[opacity,transform] motion-safe:active:scale-[0.98] hover:opacity-90 disabled:pointer-events-none disabled:opacity-50 sm:w-auto ${focusRing}`}
            >
              {busy === 'reject' && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
              {t('labQa.rejectAndRecollect')}
            </button>
            </form>
          </section>

          {/* Report amendment */}
          <section className={cardClass} aria-labelledby="lab-qa-amend-title">
            <Eyebrow>{t('pro3.lab.eyebrowQuality')}</Eyebrow>
            <h2
              id="lab-qa-amend-title"
              className="mt-1.5 text-2xl font-bold tracking-tight text-sw-forest"
            >
              {t('labQa.amendReport')}
            </h2>
            <p className="mt-1 text-base leading-relaxed text-sw-muted">{t('labQa.amendHint')}</p>
            <form onSubmit={(e) => { e.preventDefault(); void submitAmendment() }} noValidate>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field id="qa-amend-reason" label={t('labQa.amendmentReason')}>
            <span className="relative block">
              <select
                  id="qa-amend-reason"
                  className={selectClass}
                  value={amendForm.reason}
                  onChange={(e) => setAmendForm((f) => ({ ...f, reason: e.target.value }))}
                >
                  {REPORT_AMENDMENT_REASONS.map((r) => (
                    <option key={r} value={r}>{t(`prov2.lab.amendReason.${r}`)}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute end-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-forest" aria-hidden="true" />
              </span>
              </Field>
              <Field id="qa-amend-file" label={t('labQa.amendedFile')}>
                <input
                  ref={amendFileRef}
                  id="qa-amend-file"
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  className={`${inputClass} py-2.5 file:me-3 file:min-h-12 file:rounded-full file:border-0 file:bg-sw-sage file:px-4 file:text-base file:font-bold file:text-sw-forest`}
                  onChange={(e) => setAmendFile(e.target.files?.[0] ?? null)}
                />
              </Field>
              <Field
                id="qa-amend-note"
                label={`${t('labQa.note')} *`}
                className="sm:col-span-2"
              >
                <input
                  id="qa-amend-note"
                  value={amendForm.note}
                  className={inputClass}
                  onChange={(e) => setAmendForm((f) => ({ ...f, note: e.target.value }))}
                />
              </Field>
            </div>
            <button
              type="submit"
              disabled={busy !== null}
              aria-busy={busy === 'amend' || undefined}
              className={`mt-6 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-8 text-lg font-bold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage disabled:pointer-events-none disabled:opacity-50 sm:w-auto ${focusRing}`}
            >
              {busy === 'amend' && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
              {t('labQa.amendAndNotify')}
            </button>
            </form>
          </section>
        </>
      )}
    </div>
  )
}
