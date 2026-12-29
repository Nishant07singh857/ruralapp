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
import { Coins, RefreshCw, Wallet, CreditCard, Receipt, Calendar, Landmark, Percent, ArrowDown } from 'lucide-react'
import { ErrorState, Currency } from '@/components/app/common/states'
import { toast } from 'sonner'
import { formatINR } from '@/lib/money'
import {
  EmptyArt, MiniBars, PanelHead, ProgressRing, RichRow, SectionCard,
  Segmented, SkeletonRows, StatHero, fmtDate, rise, dateLocale } from './ui'
import { friendlyError } from '@/lib/friendly-error'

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
  nextCycleEnd?: string | null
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
  const [ledger, setLedger] = React.useState<'all' | 'settlements' | 'payouts'>('all')

  const load = React.useCallback(async () => {
    setError(null)
    try {
      const d = await api.get<EarningsData>('/pharmacy/earnings')
      setData({ ...d, settlements: d.settlements ?? [], payouts: d.payouts ?? [], invoices: d.invoices ?? [], unsettled: d.unsettled ?? { orderCount: 0, grossPaise: 0, estimatedCommissionPaise: 0, estimatedNetPayablePaise: 0 } })
    } catch (e: any) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])
  React.useEffect(() => { load() }, [load])

  if (!pharmacyId && !loading && !data) {
    return <EmptyArt kind="earnings" title={t('pro3.pharm.noPharmacyLinked')} sub={t('pro3.pharm.contactAdmin')} />
  }

  const summary = data ? [
    { label: t('pharmv2.earnings.payableBalance'), value: data.payableBalancePaise, icon: Wallet, tone: 'bg-sw-forest text-sw-cream' },
    { label: t('pharmv2.earnings.paidOut'), value: data.paidOutPaise, icon: Landmark, tone: 'bg-sw-mint text-sw-forest' },
    { label: t('pharmv2.earnings.unsettledEstimate'), value: data.unsettled.estimatedNetPayablePaise, icon: Calendar, tone: 'bg-sw-lime text-sw-forest' },
    { label: t('pharmv2.earnings.lifetimeNet'), value: data.lifetimeNetPayablePaise, icon: Coins, tone: 'bg-sw-sage text-sw-forest' },
  ] : []

  return (
    <div className="ph-sec min-w-0 space-y-6 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('pro3.pharm.earningsEyebrow')}
        title={t('phdash.earnings')}
        accent={t('pro3.pharm.earningsAccent')}
        sub={t('pharmv2.earnings.subtitle')}
        actions={
          <Button className="rounded-full" variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined}>
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden /><span className="rounded-full hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        }
      />

      {loading ? <SkeletonRows label={t('common.loading')} />
      : error ? <ErrorState message={error} onRetry={load} />
      : !data || (data.settlements.length === 0 && data.unsettled.orderCount === 0) ? (
        <EmptyArt kind="earnings" title={t('pharmv2.earnings.emptyTitle')} sub={t('pharmv2.earnings.emptyMessage')} />
      ) : (
        <>
          {(() => {
            const chrono = [...data.settlements].reverse()
            const spark = chrono.map((st) => st.netPayablePaise)
            const last = spark[spark.length - 1]
            const prev = spark[spark.length - 2]
            const deltaPct = prev > 0 && last != null ? Math.round(((last - prev) / prev) * 100) : null
            const commissionPct = data.lifetimeGrossPaise > 0
              ? Math.round((data.lifetimeCommissionPaise / data.lifetimeGrossPaise) * 100)
              : 0
            return (
              <div className="grid gap-3 lg:grid-cols-3">
                <div {...rise(0)} className="lg:col-span-2">
                  <StatHero
                    tone="forest"
                    icon={<Wallet className="h-5 w-5" aria-hidden />}
                    label={summary[0]?.label}
                    value={formatINR(data.payableBalancePaise)}
                    sub={spark.length > 1 ? t('pharmv6.earnings.settlementTrend') : t('pharmv2.earnings.noSettlements')}
                    spark={spark.length > 1 ? spark : undefined}
                    delta={deltaPct != null ? `${deltaPct >= 0 ? '+' : ''}${deltaPct}%` : undefined}
                    deltaLabel={deltaPct != null ? t('pharmv6.earnings.vsLastSettlement') : undefined}
                  />
                </div>
                <div {...rise(1)}>
                  <SectionCard title={t('pharmv6.earnings.commissionShare')} eyebrow={t('pharmv2.earnings.lifetimeCommission')}>
                    <div className="flex flex-wrap items-center gap-4">
                      <ProgressRing value={commissionPct} size={72} label={`${commissionPct}%`} sub={t('pharmv2.earnings.commission')} />
                      <dl className="min-w-0 flex-1 space-y-2 text-base">
                        {summary.slice(1).map((row) => (
                          <div key={row.label} className="flex items-baseline justify-between gap-3 border-b border-sw-hairline pb-2 last:border-b-0 last:pb-0">
                            <dt className="min-w-0 break-words text-sw-muted">{row.label}</dt>
                            <dd className="shrink-0 font-bold tabular-nums text-sw-forest"><Currency amount={row.value} /></dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  </SectionCard>
                </div>
              </div>
            )
          })()}

          <p className="ph-rowcard rounded-[20px] bg-sw-sage px-3 py-2 text-base leading-relaxed text-sw-ink">
            {t('fix3.nextSettlement', { date: data.nextCycleEnd ? fmtDate(data.nextCycleEnd) : '—' })}
          </p>

          <div className="ph-toolbar">
          <Segmented
            className="ph-tabs"
            value={ledger}
            onChange={(v) => setLedger(v as typeof ledger)}
            options={[
              { value: 'all', label: t('pro3.pharm.filterAll') },
              { value: 'settlements', label: t('pharmv2.earnings.settlements'), badge: data.settlements.length },
              { value: 'payouts', label: t('pharmv2.earnings.payouts'), badge: data.payouts.length },
            ]}
          />
          </div>

          {data.settlements.length > 1 && ledger !== 'payouts' && (
            <SectionCard title={t('pharmv2.settlementsChart')} eyebrow={t('pharmv2.earnings.settlements')}>
              <MiniBars
                ariaLabel={t('pharmv2.settlementsChart')}
                data={[...data.settlements].slice(0, 7).reverse().map((st) => st.netPayablePaise)}
                labels={[...data.settlements].slice(0, 7).reverse().map((st) => new Date(st.periodEnd).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }))}
                format={(v) => formatINR(v)}
              />
            </SectionCard>
          )}

          <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]"><CardContent className="px-4 sm:px-5">
            <dl className="divide-y divide-sw-hairline text-base">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <dt className="rounded-full inline-flex items-center gap-1.5 text-sw-muted"><Receipt className="h-4 w-4 shrink-0" aria-hidden />{t('pharmv2.earnings.lifetimeGross')}</dt>
                <dd className="text-xl font-bold tabular-nums text-sw-forest"><Currency amount={data.lifetimeGrossPaise} /></dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <dt className="rounded-full inline-flex items-center gap-1.5 text-sw-muted"><Percent className="h-4 w-4 shrink-0" aria-hidden />{t('pharmv2.earnings.lifetimeCommission')}</dt>
                <dd className="text-xl font-bold tabular-nums text-sw-forest"><Currency amount={data.lifetimeCommissionPaise} /></dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <dt className="rounded-full inline-flex items-center gap-1.5 text-sw-muted"><Calendar className="h-4 w-4 shrink-0" aria-hidden />{t('pharmv2.earnings.unsettledOrders')}</dt>
                <dd className="rounded-full text-xl font-bold tabular-nums text-sw-forest">{data.unsettled.orderCount} <span className="text-base text-sw-muted">(<Currency amount={data.unsettled.grossPaise} /> {t('pharmv2.earnings.gross')})</span></dd>
              </div>
            </dl>
          </CardContent></Card>

          {ledger !== 'payouts' && (
          <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
            <CardHeader className="rounded-full pb-2"><CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <Receipt className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />{t('pharmv2.earnings.settlements')}<span aria-hidden className="size-2.5 rounded-full bg-sw-forest" /><span className="ph-listhead-count bg-sw-mint text-sw-forest">{data.settlements.length}</span>
            </CardTitle></CardHeader>
            <CardContent>
              {data.settlements.length === 0 ? (
                <p className="text-base text-sw-muted">{t('pharmv2.earnings.noSettlements')}</p>
              ) : (
                <div className="space-y-2 divide-y divide-sw-hairline">
                  {data.settlements.map((s, idx) => (
                    <div key={s.id} {...rise(idx)} className="p-5 sm:p-6">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-lg font-semibold text-sw-forest">
                            {fmtDate(s.periodStart)} – {fmtDate(s.periodEnd)}
                          </div>
                          <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{s.orderCount} {t('pharmv2.earnings.orders')}</div>
                        </div>
                        <div className="text-end shrink-0">
                          <div className="text-xl font-bold tabular-nums tracking-[-0.02em] text-sw-forest"><Currency amount={s.netPayablePaise} /></div>
                          <Badge variant="secondary" className={`rounded-full px-3 py-1 text-sm font-bold ${statusTone(s.status)}`}>{t(`sub.status.${s.status}`) !== `sub.status.${s.status}` ? t(`sub.status.${s.status}`) : s.status.replaceAll('_', ' ')}</Badge>
                        </div>
                      </div>
                      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-sw-hairline pt-3 text-base min-[600px]:grid-cols-4">
                        <div><dt className="rounded-full text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pharmv2.earnings.gross')}</dt><dd className="font-bold tabular-nums"><Currency amount={s.grossPaise} /></dd></div>
                        <div><dt className="rounded-full text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pharmv2.earnings.commission')}</dt><dd className="font-bold tabular-nums"><Currency amount={s.commissionPaise} /></dd></div>
                        <div><dt className="rounded-full text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">GST</dt><dd className="font-bold tabular-nums"><Currency amount={s.gstOnCommissionPaise} /></dd></div>
                        <div><dt className="rounded-full text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">TDS</dt><dd className="font-bold tabular-nums"><Currency amount={s.tdsPaise} /></dd></div>
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          )}
          {ledger !== 'settlements' && (
          <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
            <CardHeader className="rounded-full pb-2"><CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <CreditCard className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />{t('pharmv2.earnings.payouts')}<span aria-hidden className="size-2.5 rounded-full bg-sw-forest" /><span className="ph-listhead-count bg-sw-mint text-sw-forest">{data.payouts.length}</span>
            </CardTitle></CardHeader>
            <CardContent>
              {data.payouts.length === 0 ? (
                <p className="text-base text-sw-muted">{t('pharmv2.earnings.noPayouts')}</p>
              ) : (
                <div className="space-y-2 divide-y divide-sw-hairline">
                  {data.payouts.map((p, idx) => (
                    <div key={p.id} {...rise(idx)}>
                      <RichRow
                        flat
                        icon={<Landmark className="h-5 w-5" aria-hidden />}
                        title={fmtDate(p.paidAt || p.createdAt)}
                        sub={p.providerRef || p.failureReason || '—'}
                        status={t(`sub.status.${p.status}`) !== `sub.status.${p.status}` ? t(`sub.status.${p.status}`) : p.status.replaceAll('_', ' ')}
                        statusTone={p.status === 'PAID' ? 'forest' : p.status === 'FAILED' ? 'danger' : 'amber'}
                        right={<span className="ph-amount text-sw-forest">{formatINR(p.amountPaise)}</span>}
                      />
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          )}
          {data.invoices.length > 0 && ledger === 'all' && (
            <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
              <CardHeader className="rounded-full pb-2"><CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
                <Receipt className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />{t('pharmv2.earnings.invoices')}<span aria-hidden className="size-2.5 rounded-full bg-sw-forest" /><span className="ph-listhead-count bg-sw-mint text-sw-forest">{data.invoices.length}</span>
              </CardTitle></CardHeader>
              <CardContent><div className="space-y-2 divide-y divide-sw-hairline">
                {data.invoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-2 p-5 sm:p-6">
                    <div>
                      <div className="font-bold text-base">{inv.invoiceNumber}</div>
                      <div className="text-sm text-sw-muted">{fmtDate(inv.issuedAt)} · {t(`sub.status.${inv.status}`) !== `sub.status.${inv.status}` ? t(`sub.status.${inv.status}`) : inv.status.replaceAll('_', ' ')}</div>
                    </div>
                    <div className="text-xl font-bold tabular-nums tracking-[-0.02em] text-sw-forest"><Currency amount={inv.totalPaise} /></div>
                  </div>
                ))}
              </div></CardContent>
            </Card>
          )}
          <Button
            variant="outline"
            className="rounded-full min-h-14 w-full justify-between px-6 font-bold sm:w-auto"
            onClick={() => {
              const rows = [
                ['periodStart', 'periodEnd', 'status', 'orders', 'grossPaise', 'commissionPaise', 'gstPaise', 'tdsPaise', 'netPayablePaise'],
                ...data.settlements.map((st) => [st.periodStart, st.periodEnd, st.status, st.orderCount, st.grossPaise, st.commissionPaise, st.gstOnCommissionPaise, st.tdsPaise, st.netPayablePaise]),
              ]
              const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url; a.download = 'swasth-earnings-statement.csv'; a.click()
              URL.revokeObjectURL(url)
            }}
          >
            {t('pharmv2.downloadStatement')} <ArrowDown className="h-4 w-4" aria-hidden />
          </Button>
        </>
      )}
    </div>
  )
}
