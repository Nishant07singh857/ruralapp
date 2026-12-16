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
    { label: t('pharmv2.earnings.payableBalance'), value: data.payableBalancePaise, icon: Wallet, tone: 'bg-sw-forest text-sw-cream' },
    { label: t('pharmv2.earnings.paidOut'), value: data.paidOutPaise, icon: Landmark, tone: 'bg-sw-mint text-sw-forest' },
    { label: t('pharmv2.earnings.unsettledEstimate'), value: data.unsettled.estimatedNetPayablePaise, icon: Calendar, tone: 'bg-sw-lime text-sw-forest' },
    { label: t('pharmv2.earnings.lifetimeNet'), value: data.lifetimeNetPayablePaise, icon: Coins, tone: 'bg-sw-sage text-sw-forest' },
  ] : []

  return (
    <div className="space-y-6 pb-6 text-sw-ink">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <Eyebrow>{t('pro3.pharm.earningsEyebrow')}</Eyebrow>
          <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            {t('phdash.earnings')} <span className="text-sw-olive">{t('pro3.pharm.earningsAccent')}</span>
          </h1>
          <p className="mt-2 max-w-3xl text-lg leading-relaxed text-sw-muted">
            {t('pharmv2.earnings.subtitle')}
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
          title={t('pharmv2.earnings.emptyTitle')}
          message={t('pharmv2.earnings.emptyMessage')} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {summary.map((s) => (
              <Card key={s.label} className="overflow-hidden rounded-[1.75rem] border-sw-hairline bg-sw-card py-0 shadow-none"><CardContent className={`h-full space-y-2 p-5 ${s.tone}`}>
                <div className="flex items-center justify-between">
                  <span className="text-base font-medium">{s.label}</span><s.icon className="h-5 w-5" aria-hidden />
                </div>
                <div className="break-words text-[2rem] font-medium leading-[1.05] tabular-nums tracking-tight sm:text-4xl"><Currency amount={s.value} /></div>
              </CardContent></Card>
            ))}
          </div>

          <Card className="rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none"><CardContent className="px-4 sm:px-5">
            <dl className="divide-y divide-sw-hairline text-base">
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="inline-flex items-center gap-1.5 text-sw-muted"><Receipt className="h-4 w-4 shrink-0" aria-hidden />{t('pharmv2.earnings.lifetimeGross')}</dt>
                <dd className="text-xl font-medium tabular-nums text-sw-forest"><Currency amount={data.lifetimeGrossPaise} /></dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="inline-flex items-center gap-1.5 text-sw-muted"><Percent className="h-4 w-4 shrink-0" aria-hidden />{t('pharmv2.earnings.lifetimeCommission')}</dt>
                <dd className="text-xl font-medium tabular-nums text-sw-forest"><Currency amount={data.lifetimeCommissionPaise} /></dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="inline-flex items-center gap-1.5 text-sw-muted"><Calendar className="h-4 w-4 shrink-0" aria-hidden />{t('pharmv2.earnings.unsettledOrders')}</dt>
                <dd className="text-xl font-medium tabular-nums text-sw-forest">{data.unsettled.orderCount} <span className="text-base text-sw-muted">(<Currency amount={data.unsettled.grossPaise} /> {t('pharmv2.earnings.gross')})</span></dd>
              </div>
            </dl>
          </CardContent></Card>

          <Card className="rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none">
            <CardHeader className="pb-2"><CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <Receipt className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />{t('pharmv2.earnings.settlements')}
            </CardTitle></CardHeader>
            <CardContent>
              {data.settlements.length === 0 ? (
                <p className="text-base text-sw-muted">{t('pharmv2.earnings.noSettlements')}</p>
              ) : (
                <div className="space-y-2">
                  {data.settlements.map((s) => (
                    <div key={s.id} className="rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-4 sm:p-5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-lg font-semibold text-sw-forest">
                            {new Date(s.periodStart).toLocaleDateString('en-IN')} – {new Date(s.periodEnd).toLocaleDateString('en-IN')}
                          </div>
                          <div className="text-[13px] font-semibold text-sw-muted">{s.orderCount} {t('pharmv2.earnings.orders')}</div>
                        </div>
                        <div className="text-end shrink-0">
                          <div className="text-2xl font-medium tabular-nums tracking-tight text-sw-forest"><Currency amount={s.netPayablePaise} /></div>
                          <Badge variant="secondary" className={`rounded-full px-3 py-1 text-[13px] font-semibold ${statusTone(s.status)}`}>{s.status}</Badge>
                        </div>
                      </div>
                      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-sw-hairline pt-3 text-base min-[600px]:grid-cols-4">
                        <div><dt className="text-[13px] font-semibold text-sw-muted">{t('pharmv2.earnings.gross')}</dt><dd className="font-medium tabular-nums"><Currency amount={s.grossPaise} /></dd></div>
                        <div><dt className="text-[13px] font-semibold text-sw-muted">{t('pharmv2.earnings.commission')}</dt><dd className="font-medium tabular-nums"><Currency amount={s.commissionPaise} /></dd></div>
                        <div><dt className="text-[13px] font-semibold text-sw-muted">GST</dt><dd className="font-medium tabular-nums"><Currency amount={s.gstOnCommissionPaise} /></dd></div>
                        <div><dt className="text-[13px] font-semibold text-sw-muted">TDS</dt><dd className="font-medium tabular-nums"><Currency amount={s.tdsPaise} /></dd></div>
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none">
            <CardHeader className="pb-2"><CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <CreditCard className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />{t('pharmv2.earnings.payouts')}
            </CardTitle></CardHeader>
            <CardContent>
              {data.payouts.length === 0 ? (
                <p className="text-base text-sw-muted">{t('pharmv2.earnings.noPayouts')}</p>
              ) : (
                <div className="space-y-2">
                  {data.payouts.map((p) => (
                    <div key={p.id} className="rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-4 sm:p-5">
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
                <Receipt className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />{t('pharmv2.earnings.invoices')}
              </CardTitle></CardHeader>
              <CardContent><div className="space-y-2">
                {data.invoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-2 rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-4 sm:p-5">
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
