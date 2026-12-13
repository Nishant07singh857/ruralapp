'use client'

// Admin settlements & payouts — minimal real-data view over
// /api/v1/admin/settlements (+ generate / approve) and
// /api/v1/admin/reconciliation. Approve attempts a real RazorpayX payout;
// if the provider is not configured the API fails closed and the error is
// shown verbatim (settlement stays APPROVED, never fake-PAID).

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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
  const tt = React.useCallback(
    (key: string, fallback: string) => (t(key) === key ? fallback : t(key)),
    [t],
  )
  const [items, setItems] = React.useState<SettlementRow[]>([])
  const [recon, setRecon] = React.useState<Reconciliation | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)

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
      toast.success(`${tt('settle.admin.generated', 'Settlements generated')} (${result.cycleKey}): ${created}`)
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
        `/admin/settlements/${id}/approve`, {},
      )
      toast.success(`${tt('settle.admin.approved', 'Approved')} — ${result.settlement.status} / ${result.payout?.status ?? '—'}`)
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
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Landmark className="h-5 w-5 text-primary" />
            {tt('settle.admin.title', 'Settlements & Payouts')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {tt('settle.admin.subtitle', 'Weekly pharmacy settlements (Mon–Sun, IST). Generate creates drafts for the last completed cycle; approve pays via RazorpayX.')}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <Button size="sm" onClick={generate} disabled={busy !== null}>
            {busy === 'generate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {tt('settle.admin.generate', 'Generate last cycle')}
          </Button>
        </div>
      </div>

      {loading ? <LoadingState message={t('common.loading')} />
      : error ? <ErrorState message={error} onRetry={load} />
      : (
        <>
          {recon && (
            <Card><CardContent className="p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                {recon.ok
                  ? <><CheckCircle2 className="h-4 w-4 text-success" />{tt('settle.admin.reconOk', 'Reconciliation clean (last 30 days)')}</>
                  : <><AlertTriangle className="h-4 w-4 text-warning" />{recon.mismatches.length} {tt('settle.admin.reconMismatches', 'reconciliation mismatch(es) — last 30 days')}</>}
              </div>
              <div className="text-xs text-muted-foreground">
                {recon.totals.deliveredOrders} delivered · {recon.totals.successPayments} paid · {recon.totals.settlements} settlements · {recon.totals.paidPayouts} payouts (<Currency amount={recon.totals.paidPayoutTotalPaise} />)
              </div>
              {recon.mismatches.slice(0, 10).map((m, i) => (
                <div key={`${m.type}-${m.referenceId}-${i}`} className="text-xs rounded border border-border bg-secondary text-warning p-2">
                  <strong>{m.type}</strong> · {m.referenceId} · {m.detail}
                  {m.diffPaise !== null && <> · diff <Currency amount={m.diffPaise} /></>}
                </div>
              ))}
            </CardContent></Card>
          )}

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">
              {tt('settle.settlements', 'Weekly settlements')}
            </CardTitle></CardHeader>
            <CardContent>
              {items.length === 0 ? (
                <EmptyState icon={Landmark}
                  title={tt('settle.admin.emptyTitle', 'No settlements yet')}
                  message={tt('settle.admin.emptyMessage', 'Generate the last completed weekly cycle to create draft settlements for approved pharmacies.')} />
              ) : (
                <div className="space-y-2 max-h-[32rem] overflow-y-auto pr-1">
                  {items.map((s) => (
                    <div key={s.id} className="rounded-lg border border-border/60 p-3">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="min-w-0">
                          <div className="font-medium text-sm">{s.pharmacyName || s.pharmacyId} · {s.cycleKey}</div>
                          <div className="text-xs text-muted-foreground">
                            {s.orderCount} orders · gross <Currency amount={s.grossPaise} /> · commission <Currency amount={s.commissionPaise} /> · GST <Currency amount={s.gstOnCommissionPaise} /> · TDS <Currency amount={s.tdsPaise} />
                            {s.payout?.failureReason && <span className="text-destructive"> · {s.payout.failureReason}</span>}
                            {s.payout?.providerRef && <span> · {s.payout.providerRef}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            <div className="font-semibold"><Currency amount={s.netPayablePaise} /></div>
                            <Badge variant="secondary">{s.status}{s.payout ? ` / ${s.payout.status}` : ''}</Badge>
                          </div>
                          {(s.status === 'DRAFT' || s.status === 'APPROVED') && s.netPayablePaise > 0 && (
                            <Button size="sm" onClick={() => approve(s.id)} disabled={busy !== null}>
                              {busy === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                              {s.status === 'DRAFT'
                                ? tt('settle.admin.approvePay', 'Approve & pay')
                                : tt('settle.admin.retryPayout', 'Retry payout')}
                            </Button>
                          )}
                        </div>
                      </div>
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
