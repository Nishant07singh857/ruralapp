'use client'

// Admin settlements & payouts — minimal real-data view over
// /api/v1/admin/settlements (+ generate / approve) and
// /api/v1/admin/reconciliation. Approve attempts a real RazorpayX payout;
// if the provider is not configured the API fails closed and the error is
// shown verbatim (settlement stays APPROVED, never fake-PAID).

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Landmark, RefreshCw, Play, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react'
import { LoadingState, EmptyState, ErrorState, Currency } from '@/components/app/common/states'
import { toast } from 'sonner'

interface SettlementRow {
  id: string; pharmacyId: string; pharmacyName: string | null; cycleKey: string
  periodStart: string; periodEnd: string; status: string; orderCount: number
  grossPaise: number; commissionPaise: number; gstOnCommissionPaise: number
  tdsPaise: number; netPayablePaise: number
  payout: { id: string; status: string; amountPaise: number; providerRef: string | null; failureReason: string | null } | null
}

interface Reconciliation {
  ok: boolean
  mismatches: Array<{ type: string; referenceId: string; expectedPaise: number | null; actualPaise: number | null; diffPaise: number | null; detail: string }>
  totals: { deliveredOrders: number; successPayments: number; settlements: number; paidPayouts: number; paidPayoutTotalPaise: number }
}

export function AdminSettlementsView() {
  const t = useT()
  const [items, setItems] = React.useState<SettlementRow[]>([])
  const [recon, setRecon] = React.useState<Reconciliation | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  // Sensitive payout confirmation (HIGH 21): typed phrase + reason.
  const [confirming, setConfirming] = React.useState<string | null>(null)
  const [confirmText, setConfirmText] = React.useState('')
  const [reason, setReason] = React.useState('')

  const load = React.useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [settlements, reconciliation] = await Promise.all([
        api.get<{ items: SettlementRow[] }>('/admin/settlements?limit=100'),
        api.get<Reconciliation>('/admin/reconciliation'),
      ])
      setItems(settlements.items || [])
      setRecon(reconciliation)
    } catch (e: any) {
      setError(e.message); toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])
  React.useEffect(() => { load() }, [load])

  const generate = async () => {
    setBusy('generate')
    try {
      const result = await api.post<{ cycleKey: string; results: Array<{ created: boolean }> }>(
        '/admin/settlements', {},
      )
      const created = result.results.filter((r) => r.created).length
      toast.success(t('admin4.settlements.generatedCount', { cycle: result.cycleKey, n: created }))
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  const approve = async (id: string) => {
    setBusy(id)
    try {
      const result = await api.post<{ settlement: { status: string }; payout: { status: string } | null }>(
        `/admin/settlements/${id}/approve`,
        { confirmText: confirmText.trim(), reason: reason.trim(), idempotencyKey: `payout-approve:${crypto.randomUUID()}` },
      )
      setConfirming(null); setConfirmText(''); setReason('')
      toast.success(t('admin4.settlements.approvedStatus', { status: result.settlement.status, payout: result.payout?.status ?? '—' }))
      await load()
    } catch (e: any) {
      // Fail-closed payout errors surface here verbatim; nothing is marked paid.
      toast.error(e.message)
      await load()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-6 pb-8 text-sw-ink sm:space-y-8">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[1.75rem] bg-sw-mint p-5 sm:p-8">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('admin4.settlements.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[34px] font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-4xl">
            {t('admin4.settlements.title')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">
            {t('admin4.settlements.subtitle')}
          </p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-5xl font-bold tabular-nums tracking-tight text-sw-forest">{items.filter((s) => s.status === 'DRAFT' || s.status === 'APPROVED').length}</span><span className="text-lg text-sw-muted">{t('admin4.settlements.queueLabel')}</span></p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <Button arrowChip onClick={generate} disabled={busy !== null}>
            {busy === 'generate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {t('admin4.settlements.generate')}
          </Button>
        </div>
      </section>

      {loading ? <LoadingState message={t('common.loading')} />
      : error ? <ErrorState message={error} onRetry={load} />
      : (
        <>
          {recon && (
            <Card><CardContent className="space-y-2">
              <div className="flex items-center gap-2 text-base font-medium">
                {recon.ok
                  ? <><CheckCircle2 className="size-5 text-sw-olive" aria-hidden="true" />{t('admin4.settlements.reconOk')}</>
                  : <><AlertTriangle className="size-5 text-destructive" aria-hidden="true" />{recon.mismatches.length} {t('admin4.settlements.reconMismatches')}</>}
              </div>
              <div className="text-[13px] text-sw-muted">
                {t('admin4.settlements.reconTotals', { delivered: recon.totals.deliveredOrders, paid: recon.totals.successPayments, settlements: recon.totals.settlements, payouts: recon.totals.paidPayouts })} (<Currency amount={recon.totals.paidPayoutTotalPaise} />)
              </div>
              {recon.mismatches.slice(0, 10).map((m, i) => (
                <div key={`${m.type}-${m.referenceId}-${i}`} className="break-words rounded-[1.25rem] border border-destructive/30 bg-destructive/10 p-4 text-base text-destructive">
                  <strong>{m.type}</strong> · <span className="break-all font-mono text-[13px]">{m.referenceId}</span> · {m.detail}
                  {m.diffPaise !== null && <> · {t('admin4.settlements.diffLabel')} <Currency amount={m.diffPaise} /></>}
                </div>
              ))}
            </CardContent></Card>
          )}

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-xl font-bold tracking-tight text-sw-forest">
              {t('admin4.settlements.weekly')}
            </CardTitle></CardHeader>
            <CardContent>
              {items.length === 0 ? (
                <EmptyState icon={Landmark}
                  title={t('admin4.settlements.emptyTitle')}
                  message={t('admin4.settlements.emptyMessage')} />
              ) : (
                <div className="max-h-[36rem] space-y-3 overflow-y-auto pe-1">
                  {items.map((s) => (
                    <div key={s.id} className="rounded-[1.25rem] border border-sw-hairline p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 basis-64">
                          <div className="break-words text-lg font-bold text-sw-forest">{s.pharmacyName || s.pharmacyId} · {s.cycleKey}</div>
                          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 min-[480px]:grid-cols-3 xl:grid-cols-5">
                            {[
                              { label: t('admin4.settlements.rowSummary', { orders: s.orderCount }), value: <Currency amount={s.grossPaise} /> },
                              { label: t('admin4.settlements.commissionLabel'), value: <Currency amount={s.commissionPaise} /> },
                              { label: 'GST', value: <Currency amount={s.gstOnCommissionPaise} /> },
                              { label: 'TDS', value: <Currency amount={s.tdsPaise} /> },
                            ].map((cell) => (
                              <div key={cell.label} className="min-w-0">
                                <dt className="text-[13px] font-bold uppercase tracking-[0.06em] text-sw-muted">{cell.label}</dt>
                                <dd className="mt-0.5 break-words font-bold tabular-nums text-sw-ink">{cell.value}</dd>
                              </div>
                            ))}
                          </dl>
                          {s.payout?.failureReason && <p className="mt-2 break-words text-base font-medium text-destructive">{s.payout.failureReason}</p>}
                          {s.payout?.providerRef && <p className="mt-1 break-all font-mono text-[13px] text-sw-muted">{s.payout.providerRef}</p>}
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-3">
                          <div className="text-end">
                            <div className="text-3xl font-bold tabular-nums tracking-tight text-sw-forest"><Currency amount={s.netPayablePaise} /></div>
                            <Badge variant="secondary" className="mt-1">{t(`adm.status.${s.status}`) || s.status}{s.payout ? ` / ${t(`adm.status.${s.payout.status}`) || s.payout.status}` : ''}</Badge>
                          </div>
                          {(s.status === 'DRAFT' || s.status === 'APPROVED') && s.netPayablePaise > 0 && (
                            <Button size="sm" className="min-h-12" aria-expanded={confirming === s.id} onClick={() => { setConfirming(confirming === s.id ? null : s.id); setConfirmText(''); setReason('') }} disabled={busy !== null}>
                              {busy === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                              {s.status === 'DRAFT'
                                ? t('admin4.settlements.approvePay')
                                : t('admin4.settlements.retryPayout')}
                            </Button>
                          )}
                        </div>
                      </div>
                      {confirming === s.id && (
                        <div className="mt-4 space-y-3 rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-4 sm:p-5">
                          <p className="text-base leading-relaxed text-sw-ink">{t('adm.sensitive.payoutNote')}</p>
                          <div className="space-y-1.5">
                            <Label htmlFor={`payout-reason-${s.id}`}>{t('adm.sensitive.reason')} *</Label>
                            <Input id={`payout-reason-${s.id}`} value={reason} onChange={(e) => setReason(e.target.value)} className="bg-sw-card text-base" />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`payout-confirm-${s.id}`}>{t('adm.sensitive.typeToConfirm', { phrase: 'APPROVE PAYOUT' })} *</Label>
                            <Input id={`payout-confirm-${s.id}`} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" className="bg-sw-card text-base" />
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button arrowChip onClick={() => approve(s.id)} disabled={busy !== null || confirmText.trim() !== 'APPROVE PAYOUT' || reason.trim().length < 8} className="min-h-12 flex-1 sm:flex-none">
                              {busy === s.id ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
                              {t('adm.sensitive.confirmPayout')}
                            </Button>
                            <Button variant="outline" onClick={() => { setConfirming(null); setConfirmText(''); setReason('') }} disabled={busy !== null} className="min-h-12 flex-1 sm:flex-none">
                              {t('common.cancel')}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
