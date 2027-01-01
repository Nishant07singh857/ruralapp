'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Megaphone, RefreshCw, MapPin, Clock, MessageCircle, MoreHorizontal, User, FileText,
} from 'lucide-react'
import {
  ErrorState, StatusBadge,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { ListToolbar } from '@/components/app/common/list-tools'
import { applyListFilter, type ListSort } from '@/lib/list-tools'
import {
  AgePill, AvatarStack, EmptyArt, PanelHead, Segmented, SkeletonRows, durationLabel, fmtTime, rise, urgencyTone,
} from './ui'
import { friendlyError } from '@/lib/friendly-error'


interface PharmacyResponse {
  id: string
  pharmacyId: string
  status: string
}

interface MedicineRequest {
  id: string
  medicineName: string
  quantity: number
  status: string
  radiusKm: number
  notes: string | null
  createdAt: string
  expiresAt: string | null
  prescriptionId?: string | null
  prescriptionPhotoUrl?: string | null
  distanceKm?: number | null
  city?: string | null
  pincode?: string | null
  // Anonymized until the patient selects this pharmacy.
  patient?: { name: string; phone: string | null; address: string | null } | null
  responses?: PharmacyResponse[]
}

type Filter = 'all' | 'open' | 'responded'

export function PhRequests() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const [requests, setRequests] = React.useState<MedicineRequest[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [filter, setFilter] = React.useState<Filter>('all')
  const [listQuery, setListQuery] = React.useState('')
  const [listSort, setListSort] = React.useState<ListSort>('newest')
  const [visible, setVisible] = React.useState(24)
  React.useEffect(() => { setVisible(24) }, [filter, listQuery, listSort])


  const firstLoad = React.useRef(true)
  const load = React.useCallback(async () => {
    if (firstLoad.current) setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: MedicineRequest[] }>('/medicine-requests')
      setRequests(data.items || [])
    } catch (e: any) {
      setError(friendlyError(e))
    } finally {
      firstLoad.current = false
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  // Live updates
  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:request-new', handler)
    window.addEventListener('swasth:request-response', handler)
    return () => {
      window.removeEventListener('swasth:request-new', handler)
      window.removeEventListener('swasth:request-response', handler)
    }
  }, [load])

  const mine = (r: MedicineRequest) => (r.responses || []).some((x) => x.pharmacyId === pharmacyId)
  const openCount = requests.filter((r) => r.status === 'OPEN' && !mine(r)).length
  const respondedCount = requests.filter(mine).length
  const baseFiltered = requests.filter((r) => {
    if (filter === 'open') return r.status === 'OPEN' && !mine(r)
    if (filter === 'responded') return mine(r)
    return true
  })
  const filtered = applyListFilter(baseFiltered, { query: listQuery, status: 'all', sort: listSort,
        text: (r) => `${r.medicineName} ${r.patient?.name ?? ''} ${r.notes ?? ''}`,
        statusOf: (r) => r.status, dateOf: (r) => r.createdAt, nameOf: (r) => r.medicineName })

  return (
    <div className="ph-sec dense-stack min-w-0 space-y-6 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('parchi.feedTitle')}
        title={openCount === 0 ? t('pro3.pharm.requestsClear') : <span className="tabular-nums">{openCount}</span>}
        accent={openCount === 0 ? undefined : t('pro3.pharm.requestsWaiting')}
        sub={
          <>
            {t('pro3.pharm.requestsSub', { n: requests.length })}
            {respondedCount + openCount > 0 ? (
              <span className="mt-1 block text-sm font-semibold tabular-nums">
                {t('pro3.pharm.requestsHisaab', { done: respondedCount, left: openCount })}
              </span>
            ) : null}
          </>
        }
        actions={
          <Button variant="outline" size="sm" className="rounded-full font-bold" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined}>
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden /><span className="rounded-full hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        }
      />

      <div className="ph-toolbar">
      <Segmented
        className="ph-tabs"
        value={filter}
        onChange={(v) => setFilter(v as Filter)}
        options={[
          { value: 'all', label: t('pro3.pharm.filterAll'), badge: requests.length },
          { value: 'open', label: t('pro3.pharm.filterOpen'), badge: openCount },
          { value: 'responded', label: t('pro3.pharm.filterResponded'), badge: respondedCount },
        ]}
      />
      {/* Segmented above is the status filter; toolbar keeps search+sort
          only (a second Status select duplicated it). */}
      <ListToolbar query={listQuery} onQuery={setListQuery} sort={listSort} onSort={setListSort}
        count={filtered.length} total={requests.length} placeholder={t('pro3.pharm.searchRequestPlaceholder')} />
      </div>

      {loading ? (
        <SkeletonRows label={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt kind="requests" title={t('pro3.pharm.noRequests')} sub={t('pro3.pharm.noRequestsHint')} />
      ) : (
<div className="space-y-4">
        <div className="ph-listhead" aria-live="polite">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-sw-forest" />
          <span className="ph-listhead-title text-sw-forest">{t('parchi.feedTitle')}</span>
          <span className="ph-listhead-count bg-sw-mint text-sw-forest">{filtered.length}</span>
          {requests.length >= 50 && <span className="text-sm font-semibold text-sw-muted">{t('pharmv7.list.cappedLatest', { n: requests.length })}</span>}
        </div>
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {filtered.slice(0, visible).map((r, idx) => {
            const respCount = (r.responses || []).length
            const alreadyResponded = (r.responses || []).some((x) => x.pharmacyId === pharmacyId)
            return (
              <Card
                key={r.id}
                style={rise(idx).style}
                className={`pressable relative motion-safe:animate-slide-up-fade rounded-[20px] bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)] transition-[color,background-color,border-color,transform] duration-150 ease-out hover:bg-sw-sage ${!alreadyResponded && urgencyTone(r.createdAt, true) === 'danger' ? 'border-destructive/60 shadow-[inset_0_0_0_1px_var(--destructive)]' : 'border-sw-hairline hover:border-sw-olive/50'}`}
              >
                <CardContent className="space-y-3 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-lg font-semibold text-sw-forest">
                        <button type="button" onClick={() => setView('ph-request-detail', { id: r.id })} aria-label={`${t('common.viewDetails')} ${r.medicineName} — ${t(`req.status.${r.status}`)}`} className="min-w-0 break-words cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-[20px] focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive/50">{r.medicineName}</button>
                        {r.prescriptionId && (
                          <span className="ph-tag bg-sw-mint text-sw-forest">
                            <FileText className="h-4 w-4" aria-hidden /> {t('pro3.pharm.rxAttached')}
                          </span>
                        )}
                      </div>
              <div className="text-sm text-sw-muted flex items-center gap-1 mt-0.5">
                        <User className="h-4 w-4 shrink-0" aria-hidden />
                        {r.patient?.name || t('pro3.pharm.patient')} • {t('pro3.pharm.qtyLabel', { n: r.quantity })}
                      </div>
                    </div>
            <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={r.status} label={t(`req.status.${r.status}`) || r.status} />
                      <button type="button" className="ph-menu-btn" onClick={() => setView('ph-request-detail', { id: r.id })} aria-label={`${t('common.viewDetails')} ${r.medicineName}`}>
                        <MoreHorizontal className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                  </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sw-muted">
                    <AgePill t={t} iso={r.createdAt} open={!alreadyResponded} />
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-4 w-4 shrink-0" aria-hidden /> {fmtTime(r.createdAt)}
                    </span>
                    {r.expiresAt && new Date(r.expiresAt).getTime() > Date.now() && (
                      <span className="inline-flex items-center gap-0.5 font-semibold text-sw-forest">
                        {t('pharmv6.requests.expiresIn', { age: durationLabel(t, (new Date(r.expiresAt).getTime() - Date.now()) / 60000) })}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-0.5">
                      <MapPin className="h-4 w-4" aria-hidden />
                      {r.distanceKm != null
                        ? t('parchi.distanceKm', { distance: r.distanceKm.toFixed(1) })
                        : [r.city, r.pincode].filter(Boolean).join(' ') || '—'}
                    </span>
                    <span className="ph-tag bg-sw-sage text-sw-forest">
                      {r.radiusKm >= 10000 ? t('parchi.radiusIndia') : t('pro3.pharm.radiusKm', { n: r.radiusKm })}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <MessageCircle className="h-4 w-4" aria-hidden /> {t('pro3.pharm.responseCount', { n: respCount })}
                    </span>
                  </div>

                  {r.prescriptionPhotoUrl && (
                    <button
                      type="button"
                      className="relative z-10 block w-full overflow-hidden rounded-[20px] outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                      onClick={() => setView('ph-request-detail', { id: r.id })}
                      aria-label={`${t('parchi.viewPhoto')} — ${r.medicineName}`}
                    >
                      <img
                        src={r.prescriptionPhotoUrl}
                        alt={t('parchi.photoAlt')}
                        loading="lazy"
                        className="h-36 w-full object-cover"
                      />
                    </button>
                  )}

                  {r.notes && (
            <div className="ph-desc line-clamp-2 rounded-[20px] bg-sw-sage px-3 py-2">
                      {r.notes}
                    </div>
                  )}

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t border-sw-hairline pt-3">
                    <span className="flex items-center gap-2">
                      <AvatarStack names={[r.patient?.name || t('pro3.pharm.patient')]} />
                    {alreadyResponded ? (
                      <span className="ph-tag bg-sw-mint text-sw-forest">
                        <CheckCircleSmall /> {t('phdash.responded')}
                      </span>
                    ) : (
                      <span className="ph-tag bg-sw-lime text-sw-forest">
                        <Megaphone className="h-4 w-4" aria-hidden /> {t('pro3.pharm.pendingResponse')}
                      </span>
                    )}
                    </span>
                    <Button
                      size="sm"
                      variant={alreadyResponded ? 'outline' : 'default'}
                      className="rounded-full font-bold"
                      onClick={(e) => {
                        e.stopPropagation()
                        setView('ph-request-detail', { id: r.id })
                      }}
                      aria-label={`${alreadyResponded ? t('common.viewDetails') : t('phdash.respond')} ${r.medicineName}`}
                    >
                      {alreadyResponded ? t('common.viewDetails') : t('parchi.respondPrice')}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
        {visible < filtered.length && (
          <div className="flex flex-col items-center gap-2 pt-2">
            <p className="text-sm font-semibold tabular-nums text-sw-muted">{t('pub.dir.showing', { shown: visible, total: filtered.length })}</p>
            <Button variant="outline" className="rounded-full min-h-12 px-6 font-bold" onClick={() => setVisible((v) => v + 24)}>{t('pub.dir.loadMore')}</Button>
          </div>
        )}
        </div>
      )}
    </div>
  )
}

function CheckCircleSmall() {
  return <span className="inline-block h-2.5 w-2.5 rounded-full bg-sw-forest" aria-hidden="true" />
}
