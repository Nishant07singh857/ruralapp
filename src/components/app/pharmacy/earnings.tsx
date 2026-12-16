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
import { Eyebrow } from '@/components/design/eyebrow'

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
  if (status === 'PAID') return 'bg-sw-forest text-sw-cream'
  if (status === 'FAILED') return 'bg-destructive/10 text-destructive'
  if (status === 'APPROVED' || status === 'PROCESSING') return 'bg-sw-lime text-sw-forest'
  return 'bg-sw-sage text-sw-forest'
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
    return <EmptyState icon={Coins} title={t('pro3.pharm.noPharmacyLinked')} message={t('pro3.pharm.contactAdmin')} />
  }

  const summary = data ? [
    { label: tt('settle.payableBalance', 'Payable balance'), value: data.payableBalancePaise, icon: Wallet, tone: 'bg-sw-mint text-sw-forest' },
    { label: tt('settle.paidOut', 'Paid out to bank'), value: data.paidOutPaise, icon: Landmark, tone: 'bg-sw-mint text-sw-forest' },
    { label: tt('settle.unsettledEstimate', 'Unsettled (estimated net)'), value: data.unsettled.estimatedNetPayablePaise, icon: Calendar, tone: 'bg-sw-lime text-sw-forest' },
    { label: tt('settle.lifetimeNet', 'Lifetime net payable'), value: data.lifetimeNetPayablePaise, icon: Coins, tone: 'bg-sw-sage text-sw-forest' },
  ] : []

  return (
    <div className="space-y-6 pb-6 text-sw-ink">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <Eyebrow>{t('pro3.pharm.earningsEyebrow')}</Eyebrow>
          <h1 className="mt-2 flex items-center gap-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            <Coins className="h-8 w-8 shrink-0 text-sw-olive" aria-hidden />{t('phdash.earnings')} <span className="text-sw-olive">{t('pro3.pharm.earningsAccent')}</span>
          </h1>
          <p className="mt-2 max-w-3xl text-lg leading-relaxed text-sw-muted">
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {summary.map((s) => (
              <Card key={s.label} className="rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none"><CardContent className={`space-y-2 rounded-[1.25rem] p-5 ${s.tone}`}>
                <div className="flex items-center justify-between">
                  <span className="text-base font-medium">{s.label}</span><s.icon className="h-5 w-5" aria-hidden />
                </div>
                <div className="text-4xl font-medium tabular-nums tracking-tight"><Currency amount={s.value} /></div>
              </CardContent></Card>
            ))}
          </div>

          <Card className="rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none"><CardContent className="p-4 flex flex-wrap gap-x-6 gap-y-2 text-base">
            <span className="inline-flex items-center gap-1.5"><Receipt className="h-4 w-4 text-sw-muted" />
              {tt('settle.lifetimeGross', 'Lifetime settled gross')}: <strong><Currency amount={data.lifetimeGrossPaise} /></strong></span>
            <span className="inline-flex items-center gap-1.5"><Percent className="h-4 w-4 text-sw-muted" />
              {tt('settle.lifetimeCommission', 'Lifetime commission')}: <strong><Currency amount={data.lifetimeCommissionPaise} /></strong></span>
            <span className="inline-flex items-center gap-1.5"><Calendar className="h-4 w-4 text-sw-muted" />
              {tt('settle.unsettledOrders', 'Unsettled orders')}: <strong>{data.unsettled.orderCount}</strong>
              {' '}(<Currency amount={data.unsettled.grossPaise} /> {tt('settle.gross', 'gross')})</span>
          </CardContent></Card>

          <Card className="rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none">
            <CardHeader className="pb-2"><CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <Receipt className="h-4 w-4 text-sw-olive" />{tt('settle.settlements', 'Weekly settlements')}
            </CardTitle></CardHeader>
            <CardContent>
              {data.settlements.length === 0 ? (
                <p className="text-base text-sw-muted">{tt('settle.noSettlements', 'No settlement generated yet. Settlements run weekly (Mon–Sun).')}</p>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto pe-1">
                  {data.settlements.map((s) => (
                    <div key={s.id} className="rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-lg font-semibold text-sw-forest">
                            {new Date(s.periodStart).toLocaleDateString('en-IN')} – {new Date(s.periodEnd).toLocaleDateString('en-IN')}
                          </div>
                          <div className="text-[13px] text-sw-muted">
                            {s.orderCount} {tt('settle.orders', 'orders')} · {tt('settle.gross', 'gross')} <Currency amount={s.grossPaise} /> · {tt('settle.commission', 'commission')} <Currency amount={s.commissionPaise} /> · GST <Currency amount={s.gstOnCommissionPaise} /> · TDS <Currency amount={s.tdsPaise} />
                          </div>
                        </div>
                        <div className="text-end shrink-0">
                          <div className="text-2xl font-medium tabular-nums tracking-tight text-sw-forest"><Currency amount={s.netPayablePaise} /></div>
                          <Badge variant="secondary" className={`rounded-full px-3 py-1 text-[13px] font-semibold ${statusTone(s.status)}`}>{s.status}</Badge>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none">
            <CardHeader className="pb-2"><CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-sw-olive" />{tt('settle.payouts', 'Payouts')}
            </CardTitle></CardHeader>
            <CardContent>
              {data.payouts.length === 0 ? (
                <p className="text-base text-sw-muted">{tt('settle.noPayouts', 'No payout yet. Approved settlements are paid to your bank account.')}</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pe-1">
                  {data.payouts.map((p) => (
                    <div key={p.id} className="rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-base">{new Date(p.paidAt || p.createdAt).toLocaleDateString('en-IN')}</div>
                          <div className="text-[13px] text-sw-muted truncate">{p.providerRef || p.failureReason || '—'}</div>
                        </div>
                        <div className="text-end shrink-0">
                          <div className="text-2xl font-medium tabular-nums tracking-tight text-sw-forest"><Currency amount={p.amountPaise} /></div>
                          <Badge variant="secondary" className={`rounded-full px-3 py-1 text-[13px] font-semibold ${statusTone(p.status)}`}>{p.status}</Badge>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {data.invoices.length > 0 && (
            <Card className="rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none">
              <CardHeader className="pb-2"><CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
                <Receipt className="h-4 w-4 text-sw-olive" />{tt('settle.invoices', 'Commission invoices')}
              </CardTitle></CardHeader>
              <CardContent><div className="space-y-2 max-h-72 overflow-y-auto pe-1">
                {data.invoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-2 rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-4">
                    <div>
                      <div className="font-medium text-base">{inv.invoiceNumber}</div>
                      <div className="text-[13px] text-sw-muted">{new Date(inv.issuedAt).toLocaleDateString('en-IN')} · {inv.status}</div>
                    </div>
                    <div className="text-2xl font-medium tabular-nums tracking-tight text-sw-forest"><Currency amount={inv.totalPaise} /></div>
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
