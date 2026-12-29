'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Pill, RefreshCw, ShoppingCart, Pause, Play, Clock, Loader2, Store } from 'lucide-react'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { EmptyArt, FocalBand, FocalStat, Segmented, fmtDate, useInFlightGuard, ListSearch, SortSelect, tOr, ShowMore, useVisibleCount } from './kit'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { friendlyError } from '@/lib/friendly-error'

// Patient refills view (product-60d). INTEGRATION (coordinator): add view
// key 'refills' to ViewKey in src/store/app-store.ts + case in
// patient/views.tsx rendering <RefillsView /> (+ nav entry if desired).
// UI strings via pat2.refill.* i18n keys (dictionaries owned by coordinator).

interface Refill {
  id: string
  medicineName: string
  quantity: number
  daysSupply: number
  nextDueAt: string
  status: string
  reminderDue: boolean
  snoozedUntil: string | null
  pharmacy: { id: string; name: string; city: string | null } | null
}

export function RefillsView() {
  const t = useT()
  const guard = useInFlightGuard()
  const setView = useAppStore((s) => s.setView)
  const [items, setItems] = React.useState<Refill[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const [editQty, setEditQty] = React.useState(1)
  const [editDays, setEditDays] = React.useState(30)
  const { confirm, confirmDialog } = useConfirm()
  const [search, setSearch] = React.useState('')
  const [filter, setFilter] = React.useState<'all' | 'active' | 'paused'>('all')
  const [sort, setSort] = React.useState('due')

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Refill[] }>('/refills')
      setItems(data.items || [])
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const reorder = async (refill: Refill) => {
    if (!guard.tryStart(String(refill.id))) return
    setBusyId(refill.id)
    try {
      const data = await api.post<any>(`/refills/${refill.id}/reorder`, {})
      if (data.broadcast?.targetCount > 0) {
        toast.success(t('pat2.refill.broadcastSent', { targets: data.broadcast.targetCount }))
        if (data.request?.id) setView('request-detail', { id: data.request.id })
      } else {
        toast.error(t('pat2.request.broadcastNone'))
      }
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end(); setBusyId(null)
    }
  }

  const patch = async (refill: Refill, body: Record<string, unknown>, message: string) => {
    if (!guard.tryStart(String(refill.id))) return
    setBusyId(refill.id)
    try {
      await api.patch(`/refills/${refill.id}`, body)
      toast.success(message)
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end(); setBusyId(null)
    }
  }

  const filtered = items
    .filter((r) => {
      if (filter === 'active' && r.status !== 'ACTIVE') return false
      if (filter === 'paused' && r.status !== 'PAUSED') return false
      const q = search.trim().toLowerCase()
      return !q || `${r.medicineName || ''} ${r.pharmacy?.name || ''}`.toLowerCase().includes(q)
    })
    .sort((a, b) => sort === 'name'
      ? String(a.medicineName || '').localeCompare(String(b.medicineName || ''))
      : String(a.nextDueAt || '').localeCompare(String(b.nextDueAt || '')))
  const visible = useVisibleCount(12, `${search}|${filter}|${sort}`)

  if (loading && items.length === 0) return <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8"><DesignLoadingState label={t('common.loading')} rows={3} /></div>
  if (error && items.length === 0) return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <DesignErrorState title={t('common.error')} description={error} action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>} />
    </div>
  )

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>{t('pat2.refill.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">{t('pat2.refill.title')} <span className="text-sw-olive">{t('pat2.refill.accent')}</span></h1>
          <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">{t('pat2.refill.subtitle')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-5 w-5" aria-hidden />
          <span className="hidden sm:inline">{t('pat.refresh')}</span>
        </Button>
      </div>

      {confirmDialog}
      {error ? (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-4 text-base">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={load}>{t('common.retry')}</Button>
        </p>
      ) : null}
      {items.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <ListSearch value={search} onChange={setSearch}
              placeholder={tOr(t, 'pat2.refill.search', 'Search refills')}
              label={tOr(t, 'pat2.refill.search', 'Search refills')} />
            <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
              options={[
                { value: 'due', label: tOr(t, 'pat2.refill.sortDue', 'Due first') },
                { value: 'name', label: t('pat.sortName') },
              ]} />
          </div>
          <Segmented
            options={[
              { value: 'all', label: t('pat2.orders.all'), badge: items.length || undefined },
              { value: 'active', label: t('pat.active'), badge: items.filter((r) => r.status === 'ACTIVE').length || undefined },
              { value: 'paused', label: t('pat2.refill.paused'), badge: items.filter((r) => r.status === 'PAUSED').length || undefined },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as typeof filter)}
          />
        </>
      ) : null}
      {items.length === 0 ? (
        <EmptyArt kind="pill"
         
          title={t('pat2.refill.empty')}
          sub={t('pat2.refill.emptyMsg')}
        />
      ) : (
        <>
        {items.some((r) => r.reminderDue) ? (
          <FocalBand eyebrow={t('pat2.refill.dueNow')} delay={60}>
            <div className="mt-1 grid grid-cols-2 gap-3 sm:max-w-lg">
              <FocalStat label={t('pat2.refill.dueNow')} value={items.filter((r) => r.reminderDue).length} />
              <FocalStat label={t('pat2.refill.title')} value={items.length} />
            </div>
          </FocalBand>
        ) : null}
        {filtered.length === 0 ? (
          <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
            action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => { setSearch(''); setFilter('all') }}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.slice(0, visible.count).map((r) => {
            const due = new Date(r.nextDueAt)
            const overdue = due.getTime() < Date.now()
            return (
              <Card key={r.id} variant={r.reminderDue ? 'mint' : 'default'} className={r.reminderDue ? 'p-card p-rise border-sw-olive' : 'p-card p-rise'}>
                <CardContent className="space-y-4 p-5 sm:p-6">
                  <div className="flex items-start gap-4">
                    <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-card bg-sw-mint text-sw-forest"><Pill className="h-8 w-8" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="text-lg font-semibold leading-snug text-sw-ink">{r.medicineName}</div>
                      <div className="mt-2">
                        {r.status === 'PAUSED' ? (
                          <Sticker>{t('pat2.refill.paused')}</Sticker>
                        ) : r.reminderDue ? (
                          <Sticker tone="lime">{overdue ? t('pat2.refill.overdue') : t('pat2.refill.dueNow')}</Sticker>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-2 border-t border-sw-hairline pt-3 text-base text-sw-muted">
                    <div>{t('pat2.refill.qtyDays', { qty: r.quantity, days: r.daysSupply })}</div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
                      <span>
                        {t('pat2.refill.nextDue')} {' '}
                        <span className="font-semibold text-sw-forest">{fmtDate(due)}</span>
                      </span>
                    </div>
                    {r.pharmacy && (
                      <div className="flex items-center gap-2">
                        <Store className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
                        {t('pat2.refill.lastPharmacy', { name: r.pharmacy.name })}
                      </div>
                    )}
                    {r.snoozedUntil && new Date(r.snoozedUntil).getTime() > Date.now() && (
                      <div>{t('pat2.refill.snoozedUntil', { date: fmtDate(r.snoozedUntil) })}</div>
                    )}
                  </div>
                  <p className="text-sm leading-relaxed text-sw-muted">{t('pat.refillAskNote')}</p>
                  <div className="space-y-3 pt-1">
                    <ArrowButton className="w-full justify-center" disabled={busyId === r.id} onClick={() => reorder(r)}>
                      <span className="inline-flex items-center gap-2">
                        {busyId === r.id
                          ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                          : <ShoppingCart className="h-5 w-5" aria-hidden />}
                        {t('pat.refillAsk')}
                      </span>
                    </ArrowButton>
                    <div className="flex flex-wrap items-center gap-2">
                    {r.status === 'ACTIVE' ? (
                      <>
                        {[3, 7, 14].map((days) => (
                          <Button
                            key={days}
                            size="sm" variant="outline" disabled={busyId === r.id}
                            onClick={() => patch(r, { snoozeDays: days }, t('pat2.refill.snoozeToast'))}
                          >
                            {t('pat.snoozeDays', { days })}
                          </Button>
                        ))}
                        <Button
                          size="sm" variant="ghost" disabled={busyId === r.id}
                          onClick={() => patch(r, { status: 'PAUSED' }, t('pat2.refill.pauseToast'))}
                        >
                          <Pause className="h-5 w-5" aria-hidden /> {t('pat2.refill.pause')}
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm" variant="outline" disabled={busyId === r.id}
                        onClick={() => patch(r, { status: 'ACTIVE' }, t('pat2.refill.resumeToast'))}
                      >
                        <Play className="h-5 w-5" aria-hidden /> {t('pat2.refill.resume')}
                      </Button>
                    )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm" variant="outline" disabled={busyId === r.id}
                        onClick={() => {
                          setEditingId(editingId === r.id ? null : r.id)
                          setEditQty(r.quantity)
                          setEditDays(r.daysSupply)
                        }}
                      >
                        {t('pat.refillEdit')}
                      </Button>
                      <Button
                        size="sm" variant="ghost"
                        className="text-destructive hover:bg-destructive/10"
                        disabled={busyId === r.id}
                        onClick={async () => {
                          if (!await confirm(t('pat.refillStopConfirm'), { destructive: true })) return
                          patch(r, { status: 'CANCELLED' }, t('pat.refillStop'))
                        }}
                      >
                        {t('pat.refillStop')}
                      </Button>
                    </div>
                    {editingId === r.id && (
                      <div className="flex flex-wrap items-end gap-2 rounded-card bg-sw-sage p-3">
                        <label className="text-sm font-semibold text-sw-forest">
                          {t('req.quantity')}
                          <input
                            type="number" min={1} max={999} value={editQty}
                            onChange={(e) => setEditQty(Math.min(999, Math.max(1, Number(e.target.value) || 1)))}
                            className="mt-1 block min-h-12 w-24 rounded-2xl border border-input bg-sw-card px-4 text-base"
                          />
                        </label>
                        <label className="text-sm font-semibold text-sw-forest">
                          {t('pat2.refill.title')}
                          <input
                            type="number" min={1} max={365} value={editDays}
                            onChange={(e) => setEditDays(Math.min(365, Math.max(1, Number(e.target.value) || 30)))}
                            className="mt-1 block min-h-12 w-24 rounded-2xl border border-input bg-sw-card px-4 text-base"
                          />
                        </label>
                        <Button
                          size="sm" disabled={busyId === r.id}
                          onClick={() => {
                            setEditingId(null)
                            patch(r, { quantity: editQty, daysSupply: editDays }, tOr(t, 'pat2.refill.updated', 'Refill updated'))
                          }}
                        >
                          {t('common.save')}
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
        <ShowMore shown={Math.min(visible.count, filtered.length)} total={filtered.length}
          onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
          countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filtered.length)} of ${filtered.length}`, { shown: Math.min(visible.count, filtered.length), total: filtered.length })} />
        </>
      )}
    </div>
  )
}
