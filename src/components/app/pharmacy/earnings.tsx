'use client'

// Pharmacy earnings — REAL settlement/payout ledger numbers from
// GET /api/v1/pharmacy/earnings (src/lib/settlement.ts). No mock data:
// payable balance is the PHARMACY_PAYABLE ledger balance, paid-out is
// PAID payouts only, "unsettled" is delivered+paid-online orders not yet
// in a weekly settlement (estimate uses the same commission engine).

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Coins, RefreshCw, Wallet, CreditCard, Receipt, Calendar, Landmark, Percent } from 'lucide-react'
import { LoadingState, EmptyState, ErrorState, Currency } from '@/components/app/common/states'
import { toast } from 'sonner'

interface SettlementRow {
  id: string; cycleKey: string; periodStart: string; periodEnd: string; status: string
  orderCount: number; grossPaise: number; commissionPaise: number
  gstOnCommissionPaise: number; tdsPaise: number; netPayablePaise: number
}
interface PayoutRow {
  id: string; settlementId: string; status: string; amountPaise: number
  providerRef: string | null; failureReason: string | null; paidAt: string | null; createdAt: string
}
interface InvoiceRow {
  id: string; invoiceNumber: string; status: string; issuedAt: string; totalPaise: number
}
interface EarningsData {
  payableBalancePaise: number; paidOutPaise: number; lifetimeGrossPaise: number
  lifetimeCommissionPaise: number; lifetimeNetPayablePaise: number
  unsettled: { orderCount: number; grossPaise: number; estimatedCommissionPaise: number; estimatedNetPayablePaise: number }
  settlements: SettlementRow[]; payouts: PayoutRow[]; invoices: InvoiceRow[]
}

function statusTone(status: string): string {
  if (status === 'PAID') return 'bg-secondary text-success'
  if (status === 'FAILED') return 'bg-destructive/10 text-destructive'
  if (status === 'APPROVED' || status === 'PROCESSING') return 'bg-secondary text-warning'
  return 'bg-muted text-foreground'
}

export function PhEarnings() {
  const t = useT()
  // settle.* keys are listed in the 90-day parts file for i18n integration;
  // until they land, fall back to English instead of showing the raw key.
  const tt = React.useCallback(
    (key: string, fallback: string) => (t(key) === key ? fallback : t(key)),
    [t],
  )
  const pharmacyId = useAppStore((s) => s.session)?.pharmacyId
  const [data, setData] = React.useState<EarningsData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true); setError(null)
    try {
      setData(await api.get<EarningsData>('/pharmacy/earnings'))
    } catch (e: any) {
      setError(e.message); toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])
  React.useEffect(() => { load() }, [load])

  if (!pharmacyId && !loading && !data) {
    return <EmptyState icon={Coins} title="No pharmacy linked" message="Contact an admin." />
  }

  const summary = data ? [
    { label: tt('settle.payableBalance', 'Payable balance'), value: data.payableBalancePaise, icon: Wallet, tone: 'bg-secondary text-success' },
    { label: tt('settle.paidOut', 'Paid out to bank'), value: data.paidOutPaise, icon: Landmark, tone: 'bg-secondary text-success' },
    { label: tt('settle.unsettledEstimate', 'Unsettled (estimated net)'), value: data.unsettled.estimatedNetPayablePaise, icon: Calendar, tone: 'bg-secondary text-warning' },
    { label: tt('settle.lifetimeNet', 'Lifetime net payable'), value: data.lifetimeNetPayablePaise, icon: Coins, tone: 'bg-muted text-foreground' },
  ] : []

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Coins className="h-5 w-5 text-primary" />{t('phdash.earnings')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {tt('settle.subtitle', 'Weekly settlements from delivered, online-paid orders. Commission, GST on commission and TDS are deducted before payout. COD orders are collected by you directly and are not settled here.')}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {loading ? <LoadingState message={t('common.loading')} />
      : error ? <ErrorState message={error} onRetry={load} />
      : !data || (data.settlements.length === 0 && data.unsettled.orderCount === 0) ? (
        <EmptyState icon={Coins}
          title={tt('settle.emptyTitle', 'No earnings yet')}
          message={tt('settle.emptyMessage', 'Once patients place and pay online for delivered orders at your pharmacy, settlements and payouts will appear here.')} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {summary.map((s) => (
              <Card key={s.label}><CardContent className={`p-4 ${s.tone} rounded-lg space-y-1`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs opacity-80">{s.label}</span><s.icon className="h-4 w-4" />
                </div>
                <div className="text-xl md:text-2xl font-semibold tabular-nums"><Currency amount={s.value} /></div>
              </CardContent></Card>
            ))}
          </div>

          <Card><CardContent className="p-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-1.5"><Receipt className="h-4 w-4 text-muted-foreground" />
              {tt('settle.lifetimeGross', 'Lifetime settled gross')}: <strong><Currency amount={data.lifetimeGrossPaise} /></strong></span>
            <span className="inline-flex items-center gap-1.5"><Percent className="h-4 w-4 text-muted-foreground" />
              {tt('settle.lifetimeCommission', 'Lifetime commission')}: <strong><Currency amount={data.lifetimeCommissionPaise} /></strong></span>
            <span className="inline-flex items-center gap-1.5"><Calendar className="h-4 w-4 text-muted-foreground" />
              {tt('settle.unsettledOrders', 'Unsettled orders')}: <strong>{data.unsettled.orderCount}</strong>
              {' '}(<Currency amount={data.unsettled.grossPaise} /> {tt('settle.gross', 'gross')})</span>
          </CardContent></Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2">
              <Receipt className="h-4 w-4 text-primary" />{tt('settle.settlements', 'Weekly settlements')}
            </CardTitle></CardHeader>
            <CardContent>
              {data.settlements.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tt('settle.noSettlements', 'No settlement generated yet. Settlements run weekly (Mon–Sun).')}</p>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {data.settlements.map((s) => (
                    <div key={s.id} className="rounded-lg border border-border/60 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-sm">
                            {new Date(s.periodStart).toLocaleDateString('en-IN')} – {new Date(s.periodEnd).toLocaleDateString('en-IN')}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {s.orderCount} {tt('settle.orders', 'orders')} · {tt('settle.gross', 'gross')} <Currency amount={s.grossPaise} /> · {tt('settle.commission', 'commission')} <Currency amount={s.commissionPaise} /> · GST <Currency amount={s.gstOnCommissionPaise} /> · TDS <Currency amount={s.tdsPaise} />
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold"><Currency amount={s.netPayablePaise} /></div>
                          <Badge variant="secondary" className={statusTone(s.status)}>{s.status}</Badge>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />{tt('settle.payouts', 'Payouts')}
            </CardTitle></CardHeader>
            <CardContent>
              {data.payouts.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tt('settle.noPayouts', 'No payout yet. Approved settlements are paid to your bank account.')}</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {data.payouts.map((p) => (
                    <div key={p.id} className="rounded-lg border border-border/60 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-sm">{new Date(p.paidAt || p.createdAt).toLocaleDateString('en-IN')}</div>
                          <div className="text-xs text-muted-foreground truncate">{p.providerRef || p.failureReason || '—'}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold"><Currency amount={p.amountPaise} /></div>
                          <Badge variant="secondary" className={statusTone(p.status)}>{p.status}</Badge>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {data.invoices.length > 0 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2">
                <Receipt className="h-4 w-4 text-primary" />{tt('settle.invoices', 'Commission invoices')}
              </CardTitle></CardHeader>
              <CardContent><div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {data.invoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 p-3">
                    <div>
                      <div className="font-medium text-sm">{inv.invoiceNumber}</div>
                      <div className="text-xs text-muted-foreground">{new Date(inv.issuedAt).toLocaleDateString('en-IN')} · {inv.status}</div>
                    </div>
                    <div className="font-semibold"><Currency amount={inv.totalPaise} /></div>
                  </div>
                ))}
              </div></CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
