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
import { EmptyArt, FocalBand, FocalStat, fmtDate } from './kit'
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
  const setView = useAppStore((s) => s.setView)
  const [items, setItems] = React.useState<Refill[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const [editQty, setEditQty] = React.useState(1)
  const [editDays, setEditDays] = React.useState(30)
  const [confirmStopId, setConfirmStopId] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Refill[] }>('/refills')
      setItems(data.items || [])
    } catch (e: any) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const reorder = async (refill: Refill) => {
    setBusyId(refill.id)
    try {
      const data = await api.post<any>(`/refills/${refill.id}/reorder`, {})
      if (data.broadcast?.targetCount > 0) {
        toast.success(t('pat2.refill.broadcastSent', { targets: data.broadcast.targetCount }))
        setView('request-detail', { id: data.request.id })
      } else {
        toast.error(t('pat2.request.broadcastNone'))
      }
      await load()
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setBusyId(null)
    }
  }

  const patch = async (refill: Refill, body: Record<string, unknown>, message: string) => {
    setBusyId(refill.id)
    try {
      await api.patch(`/refills/${refill.id}`, body)
      toast.success(message)
      await load()
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setBusyId(null)
    }
  }

  if (loading) return <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8"><DesignLoadingState label={t('common.loading')} rows={3} /></div>
  if (error) return (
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
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((r) => {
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
                        onClick={() => {
                          if (confirmStopId === r.id) {
                            setConfirmStopId(null)
                            patch(r, { status: 'CANCELLED' }, t('pat.refillStop'))
                          } else setConfirmStopId(r.id)
                        }}
                      >
                        {confirmStopId === r.id ? t('pat.refillStopConfirm') : t('pat.refillStop')}
                      </Button>
                    </div>
                    {editingId === r.id && (
                      <div className="flex flex-wrap items-end gap-2 rounded-card bg-sw-sage p-3">
                        <label className="text-sm font-semibold text-sw-forest">
                          {t('req.quantity')}
                          <input
                            type="number" min={1} max={999} value={editQty}
                            onChange={(e) => setEditQty(Math.min(999, Math.max(1, Number(e.target.value) || 1)))}
                            className="mt-1 block min-h-12 w-24 rounded-full border border-sw-hairline bg-sw-card px-4 text-base"
                          />
                        </label>
                        <label className="text-sm font-semibold text-sw-forest">
                          {t('pat2.refill.title')}
                          <input
                            type="number" min={1} max={365} value={editDays}
                            onChange={(e) => setEditDays(Math.min(365, Math.max(1, Number(e.target.value) || 30)))}
                            className="mt-1 block min-h-12 w-24 rounded-full border border-sw-hairline bg-sw-card px-4 text-base"
                          />
                        </label>
                        <Button
                          size="sm" disabled={busyId === r.id}
                          onClick={() => {
                            setEditingId(null)
                            patch(r, { quantity: editQty, daysSupply: editDays }, t('pat.familyUpdated'))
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
        </>
      )}
    </div>
  )
}
