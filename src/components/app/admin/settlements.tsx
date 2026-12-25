'use client'

// Admin settlements & payouts — minimal real-data view over
// /api/v1/admin/settlements (+ generate / approve) and
// /api/v1/admin/reconciliation. Approve attempts a real RazorpayX payout;
// if the provider is not configured the API fails closed and the error is
// shown verbatim (settlement stays APPROVED, never fake-PAID).

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { AdminHero, HeroStat, BarRow, SkeletonRows, KpiGrid, safeNum, safeArr, LoadMore, RefreshError } from './shared'
import { StatHero } from '@/components/design/stat-hero'
import { SectionCard } from '@/components/design/section-card'
import { Segmented } from '@/components/design/segmented'
import { EmptyArt } from '@/components/design/empty-art'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Landmark, RefreshCw, Play, Loader2, Search } from 'lucide-react'
import { ErrorState, Currency } from '@/components/app/common/states'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDate } from '@/components/app/common/format-date'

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
  const { confirm, confirmDialog } = useConfirm()
  const [items, setItems] = React.useState<SettlementRow[]>([])
  const [recon, setRecon] = React.useState<Reconciliation | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  // Sensitive payout confirmation (HIGH 21): typed phrase + reason.
  const [confirming, setConfirming] = React.useState<string | null>(null)
  const [confirmText, setConfirmText] = React.useState('')
  const [reason, setReason] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState('all')
  const idemRef = React.useRef<Record<string,string>>({})
  const [reconVisible, setReconVisible] = React.useState(10)
  const [total, setTotal] = React.useState(0)
  const [page, setPage] = React.useState(1)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const [search, setSearch] = React.useState('')
  const [visible, setVisible] = React.useState(30)
  const [reconError, setReconError] = React.useState(false)
  const loadRef = React.useRef(false)
  const busyRef = React.useRef<string | null>(null)

  const load = React.useCallback(async () => {
    if (loadRef.current) return
    loadRef.current = true
    setLoading(true); setError(null)
    try {
      const [settlements, reconciliation] = await Promise.allSettled([
        api.get<{ items: SettlementRow[]; total: number }>('/admin/settlements?limit=100&page=1'),
        api.get<Reconciliation>('/admin/reconciliation'),
      ])
      if (settlements.status === 'fulfilled') {
        const rows = safeArr<SettlementRow>(settlements.value?.items).filter((x) => x && x.id).map((x) => ({
          ...x, status: x.status || 'DRAFT', cycleKey: x.cycleKey || '—',
          orderCount: safeNum(x.orderCount), grossPaise: safeNum(x.grossPaise),
          commissionPaise: safeNum(x.commissionPaise), gstOnCommissionPaise: safeNum(x.gstOnCommissionPaise),
          tdsPaise: safeNum(x.tdsPaise), netPayablePaise: safeNum(x.netPayablePaise),
        }))
        setItems(rows)
        setTotal(safeNum(settlements.value?.total, rows.length))
        setPage(1)
      }
      if (reconciliation.status === 'fulfilled') {
        const r: any = reconciliation.value ?? {}
        const totals = r.totals ?? {}
        setRecon({
          ok: !!r.ok,
          mismatches: safeArr<any>(r.mismatches).filter(Boolean).map((m) => ({
            type: m.type || '—', referenceId: m.referenceId || '—', detail: m.detail || '',
            expectedPaise: m.expectedPaise == null ? null : safeNum(m.expectedPaise),
            actualPaise: m.actualPaise == null ? null : safeNum(m.actualPaise),
            diffPaise: m.diffPaise == null ? null : safeNum(m.diffPaise),
          })),
          totals: {
            deliveredOrders: safeNum(totals.deliveredOrders), successPayments: safeNum(totals.successPayments),
            settlements: safeNum(totals.settlements), paidPayouts: safeNum(totals.paidPayouts),
            paidPayoutTotalPaise: safeNum(totals.paidPayoutTotalPaise),
          },
        })
        setReconError(false)
      } else {
        setReconError(true)
      }
      if (settlements.status === 'rejected') throw settlements.reason
    } catch (e) {
      setError(friendlyError(e)); toast.error(friendlyError(e))
    } finally {
      loadRef.current = false
      setLoading(false)
    }
  }, [])
  React.useEffect(() => { load() }, [load])

  const loadMore = async () => {
    if (loadingMore || items.length >= total) return
    setLoadingMore(true)
    try {
      const next = page + 1
      const data = await api.get<{ items: SettlementRow[]; total: number }>(`/admin/settlements?limit=100&page=${next}`)
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id))
        return [...prev, ...safeArr<SettlementRow>(data?.items).filter((x) => x && x.id && !seen.has(x.id))]
      })
      setTotal(safeNum(data?.total, total))
      setPage(next)
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setLoadingMore(false)
    }
  }

  const generate = async () => {
    if (busyRef.current) return
    if (!await confirm(t('admin4.settlements.generate'))) return
    busyRef.current = 'generate'
    setBusy('generate')
    try {
      const result = await api.post<{ cycleKey: string; results: Array<{ created: boolean }> }>(
        '/admin/settlements', {},
      )
      const created = safeArr<{ created: boolean }>(result?.results).filter((r) => r?.created).length
      toast.success(t('admin4.settlements.generatedCount', { cycle: result.cycleKey, n: created }))
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      busyRef.current = null
      setBusy(null)
    }
  }

  const approve = async (id: string) => {
    if (busyRef.current) return
    busyRef.current = id
    setBusy(id)
    try {
      const result = await api.post<{ settlement: { status: string }; payout: { status: string } | null }>(
        `/admin/settlements/${id}/approve`,
        { confirmText: confirmText.trim(), reason: reason.trim(), idempotencyKey: (idemRef.current[id] ??= `payout-approve:${id}:${crypto.randomUUID()}`) },
      )
      setConfirming(null); setConfirmText(''); setReason('')
      toast.success(t('admin4.settlements.approvedStatus', { status: t(`adm.status.${result.settlement.status}`), payout: result.payout ? t(`adm.status.${result.payout.status}`) : '—' }))
      await load()
    } catch (e) {
      // Fail-closed payout errors surface here verbatim; nothing is marked paid.
      toast.error(friendlyError(e))
      await load()
    } finally {
      busyRef.current = null
      setBusy(null)
    }
  }

  const filteredItems = items.filter((x) => {
    if (statusFilter !== 'all' && x.status !== statusFilter) return false
    const q = search.trim().toLowerCase()
    return !q || [x.pharmacyName, x.pharmacyId, x.cycleKey, x.status].filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q))
  })
  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      {confirmDialog}
      <AdminHero
        eyebrow={t('admin4.settlements.eyebrow')}
        title={t('admin4.settlements.title')}
        sub={t('admin4.settlements.subtitle')}
        value={<Currency amount={items.filter((x) => x.status === 'DRAFT' || x.status === 'APPROVED').reduce((a, x) => a + x.netPayablePaise, 0)} />}
        valueLabel={t('admin6.settlements.awaitingPayout')}
        action={(
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
              <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden /><span className="hidden sm:inline">{t('common.refresh')}</span>
            </Button>
            <Button arrowChip onClick={generate} disabled={busy !== null}>
              {busy === 'generate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              {t('admin4.settlements.generate')}
            </Button>
          </div>
        )}
      >
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <HeroStat label={t('admin6.settlements.grossTotal')} value={<Currency amount={items.reduce((a, x) => a + x.grossPaise, 0)} />} />
          <HeroStat label={t('admin4.settlements.commissionLabel')} value={<Currency amount={items.reduce((a, x) => a + x.commissionPaise, 0)} />} />
          <HeroStat label={t('admin6.settlements.netTotal')} value={<Currency amount={items.reduce((a, x) => a + x.netPayablePaise, 0)} />} />
          <HeroStat label={t('admin6.settlements.cycles')} value={items.length} sub={t('admin6.settlements.ordersCovered', { n: items.reduce((a, x) => a + x.orderCount, 0) })} />
        </div>
      </AdminHero>

      {loading && items.length === 0 ? <SkeletonRows label={t('common.loading')} rows={5} />
      : error && items.length === 0 ? <ErrorState message={error} onRetry={load} />
      : (
        <>
          {reconError ? <RefreshError message={t('common.error')} retryLabel={t('common.retry')} onRetry={load} /> : null}
          {recon && (
            <SectionCard tone={recon.ok ? 'mint' : 'white'} eyebrow={t('admin6.settlements.reconEyebrow')} title={recon.ok ? t('admin4.settlements.reconOk') : t.plural('admin4.settlements.reconMismatches', recon.mismatches.length)}>
              <div className="space-y-2">
              <div className="text-sm text-sw-muted">
                {t('admin4.settlements.reconTotals', { delivered: recon.totals.deliveredOrders, paid: recon.totals.successPayments, settlements: recon.totals.settlements, payouts: recon.totals.paidPayouts })} (<Currency amount={recon.totals.paidPayoutTotalPaise} />)
              </div>
              {recon.mismatches.slice(0, reconVisible).map((m, i) => (
                <div key={`${m.type}-${m.referenceId}-${i}`} className="break-words rounded-card border border-destructive/30 bg-destructive/10 p-4 text-base text-destructive">
                  <strong>{m.type}</strong> · <span className="break-all font-mono text-sm">{m.referenceId}</span> · {m.detail}
                  {m.diffPaise !== null && <> · {t('admin4.settlements.diffLabel')} <Currency amount={m.diffPaise} /></>}
                </div>
              ))}
              </div>
            </SectionCard>
          )}

          {recon && recon.mismatches.length > reconVisible ? (
            <button type="button" onClick={() => setReconVisible((v) => v + 10)} className="min-h-12 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest">
              {t('common.viewAll')} ({reconVisible}/{recon.mismatches.length})
            </button>
          ) : null}
          <KpiGrid>
            <StatHero label={t('admin6.settlements.awaitingPayout')} value={<Currency amount={items.filter((x) => x.status === 'DRAFT' || x.status === 'APPROVED').reduce((a, x) => a + x.netPayablePaise, 0)} />} icon={<Landmark aria-hidden />} tone="forest" sub={t('admin6.settlements.awaitingCount', { n: items.filter((x) => x.status === 'DRAFT' || x.status === 'APPROVED').length })} />
            <StatHero label={t('admin6.settlements.grossTotal')} value={<Currency amount={items.reduce((a, x) => a + x.grossPaise, 0)} />} tone="mint" />
            <StatHero label={t('admin4.settlements.commissionLabel')} value={<Currency amount={items.reduce((a, x) => a + x.commissionPaise, 0)} />} />
            <StatHero label={t('admin6.settlements.deductions')} value={<Currency amount={items.reduce((a, x) => a + x.gstOnCommissionPaise + x.tdsPaise, 0)} />} tone="mint" sub="GST + TDS" />
          </KpiGrid>

          <SectionCard eyebrow={t('admin6.settlements.ledgerEyebrow')} title={t('admin4.settlements.weekly')}>
            <div className="relative mb-3 min-w-0">
              <Search className="absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-sw-muted" aria-hidden="true" />
              <Input value={search} onChange={(e) => { setSearch(e.target.value); setVisible(30) }}
                placeholder={t('common.search')} aria-label={t('common.search')}
                className="rounded-full bg-sw-card ps-11 text-base" />
            </div>
            <div className="mb-4 max-w-xl">
              <Segmented
                ariaLabel={t('admin4.settlements.weekly')}
                value={statusFilter}
                onChange={(v) => { setStatusFilter(v); setVisible(30) }}
                options={[
                  { value: 'all', label: t('admin6.pharmacies.tabAll'), badge: items.length },
                  ...Array.from(new Set(items.map((x) => x.status))).map((st) => ({
                    value: st,
                    label: t(`adm.status.${st}`) || st,
                    badge: items.filter((x) => x.status === st).length,
                  })),
                ]}
              />
            </div>
              {error && items.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
              {items.length === 0 ? (
                <EmptyArt kind="box" title={t('admin4.settlements.emptyTitle')} sub={t('admin4.settlements.emptyMessage')} />
              ) : filteredItems.length === 0 ? (
                <EmptyArt kind="search" title={t('admin6.settlements.noneInFilter')}
                  action={search || statusFilter !== 'all' ? (
                    <Button variant="outline" className="min-h-12" onClick={() => { setSearch(''); setStatusFilter('all'); setVisible(30) }}>
                      {t('v6.doc.common.clearSearch')}
                    </Button>
                  ) : undefined} />
              ) : (
                <div className="space-y-3">
                  {filteredItems.slice(0, visible).map((s) => (
                    <div key={s.id} className="rounded-card border border-sw-hairline bg-sw-card p-4 transition-[transform,border-color,box-shadow] duration-200 hover:border-sw-olive/60 hover:shadow-[0_12px_28px_-18px_rgb(7_39_28/0.45)] sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 basis-64">
                          <div className="break-words text-lg font-bold text-sw-forest">{s.pharmacyName || s.pharmacyId} · {s.cycleKey}</div>
                          <div className="mt-0.5 text-sm font-medium tabular-nums text-sw-muted">
                            {fmtDate(s.periodStart)} – {fmtDate(s.periodEnd)}
                          </div>
                          <BarRow
                            label={t('admin6.settlements.netShare')}
                            value={s.grossPaise > 0 ? `${Math.round((s.netPayablePaise / s.grossPaise) * 100)}%` : '—'}
                            pct={s.grossPaise > 0 ? (s.netPayablePaise / s.grossPaise) * 100 : 0}
                            tone="olive"
                          />
                          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 min-[480px]:grid-cols-3 xl:grid-cols-5">
                            {[
                              { label: t('admin4.settlements.rowSummary', { orders: s.orderCount }), value: <Currency amount={s.grossPaise} /> },
                              { label: t('admin4.settlements.commissionLabel'), value: <Currency amount={s.commissionPaise} /> },
                              { label: 'GST', value: <Currency amount={s.gstOnCommissionPaise} /> },
                              { label: 'TDS', value: <Currency amount={s.tdsPaise} /> },
                            ].map((cell) => (
                              <div key={cell.label} className="min-w-0">
                                <dt className="text-sm font-bold uppercase tracking-[0.06em] text-sw-muted">{cell.label}</dt>
                                <dd className="mt-0.5 break-words font-bold tabular-nums text-sw-ink">{cell.value}</dd>
                              </div>
                            ))}
                          </dl>
                          {s.payout?.failureReason && <p className="mt-2 break-words text-base font-medium text-destructive">{s.payout.failureReason}</p>}
                          {s.payout?.providerRef && <p className="mt-1 break-all font-mono text-sm text-sw-muted">{s.payout.providerRef}</p>}
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-3">
                          <div className="text-end">
                            <div className="text-2xl font-bold tabular-nums tracking-tight text-sw-forest"><Currency amount={s.netPayablePaise} /></div>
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
                        <div className="mt-4 space-y-3 rounded-card border border-sw-hairline bg-sw-sage p-4 sm:p-5">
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
              <LoadMore shown={Math.min(visible, filteredItems.length)} total={filteredItems.length}
                label={t('common.viewAll')} onMore={() => setVisible((v) => v + 30)} />
              <p className="mt-4 text-center text-sm font-semibold tabular-nums text-sw-muted" aria-live="polite">
                {items.length} / {total}
              </p>
              {items.length < total ? (
                <button type="button" onClick={() => void loadMore()} disabled={loadingMore} aria-busy={loadingMore || undefined} className="mx-auto mt-2 flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest disabled:opacity-60">
                  {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {t('common.viewAll')} ({items.length}/{total})
                </button>
              ) : null}
          </SectionCard>
        </>
      )}
    </div>
  )
}
