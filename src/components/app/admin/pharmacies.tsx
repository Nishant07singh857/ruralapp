'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { formatPhoneIN } from '@/components/app/common/format-phone'
import { AdminHero, HeroStat, AgePill, SkeletonRows, BarRow, safeNum, safeArr, LoadMore, RefreshError } from './shared'
import { useAppStore } from '@/store/app-store'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/design/segmented'
import { ProgressRing } from '@/components/design/progress-ring'
import { EmptyArt } from '@/components/design/empty-art'
import { api, paiseOf } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { AdminLicenceQueue } from './licences'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Store, RefreshCw, ShieldCheck, AlertCircle, MapPin, Star, FileBadge, Calendar, User, Search,
  CheckCircle2, XCircle, Loader2,
} from 'lucide-react'
import { ErrorState, StatusBadge } from '@/components/app/common/states'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDateTime, fmtDate, fmtNumber } from '@/components/app/common/format-date'

interface PharmacyOwner {
  id: string
  name: string
  email: string
  phone?: string | null
}

interface Pharmacy {
  id: string
  name: string
  ownerName?: string | null
  address: string
  pincode?: string | null
  city?: string | null
  state?: string | null
  drugLicenseNumber?: string | null
  operatingHours?: string | null
  serviceRadiusKm: number
  rating: number
  verificationStatus: string
  verifiedAt?: string | null
  createdAt: string
  user?: PharmacyOwner | null
}

interface InventoryRow {
  id: string
  quantity: number
  mrp: number
  sellingPrice: number
  availabilityStatus: string
  expiryDate?: string | null
  batchNumber?: string | null
  medicine?: { name: string; manufacturer?: string | null; category?: string | null } | null
}

interface PharmacyDetail {
  pharmacy: Pharmacy
  inventory: InventoryRow[]
  summary: {
    totalSkus: number
    inStock: number
    lowStock: number
    nearExpiry: number
  }
}

type TabKey = 'all' | 'PENDING' | 'APPROVED' | 'REJECTED'

function verificationBadge(status: string, t: (k: string) => string) {
  if (status === 'APPROVED') {
    return (
      <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline font-medium">
        <ShieldCheck className="h-3 w-3 me-1" />{t('settle.admin.approved')}</Badge>
    )
  }
  if (status === 'REJECTED') {
    return (
      <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40 font-medium">
        <AlertCircle className="h-3 w-3 me-1" />{t('order.status.REJECTED')}</Badge>
    )
  }
  return (
    <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline font-medium">
      <Calendar className="h-3 w-3 me-1" />{t('order.payment.PENDING')}</Badge>
  )
}

export function AdminPharmacies() {
  const t = useT()

  const [pharmacies, setPharmacies] = React.useState<Pharmacy[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const viewParams = useAppStore((s) => s.viewParams)
  const [tab, setTab] = React.useState<TabKey>('all')
  const [search, setSearch] = React.useState(viewParams.q || '')
  const [visible, setVisible] = React.useState(30)
  const [total, setTotal] = React.useState(0)
  const [invVisible, setInvVisible] = React.useState(20)
  const [detailError, setDetailError] = React.useState<string | null>(null)
  const [detailId, setDetailId] = React.useState<string | null>(null)
  const loadRef = React.useRef(false)
  const submitRef = React.useRef(false)

  const [detailOpen, setDetailOpen] = React.useState(false)
  const [detailLoading, setDetailLoading] = React.useState(false)
  const [detail, setDetail] = React.useState<PharmacyDetail | null>(null)

  const [verifying, setVerifying] = React.useState<Pharmacy | null>(null)
  const [rejecting, setRejecting] = React.useState<Pharmacy | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  const load = React.useCallback(async () => {
    if (loadRef.current) return
    loadRef.current = true
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Pharmacy[]; total: number }>('/admin/pharmacies')
      const items = safeArr<Pharmacy>(data?.items).filter((x) => x && x.id)
        .map((x) => ({ ...x, name: x.name || '—', address: x.address || '', rating: safeNum(x.rating), serviceRadiusKm: safeNum(x.serviceRadiusKm) }))
      setPharmacies(items)
      setTotal(safeNum(data?.total, items.length))
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      loadRef.current = false
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = [...pharmacies].sort((a, b) => {
    const rank = (x: Pharmacy) => x.verificationStatus === 'PENDING' ? 0 : 1
    return rank(a) - rank(b) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  }).filter((p) => {
    if (tab !== 'all' && p.verificationStatus !== tab) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    return [p.name, p.ownerName, p.user?.name, p.user?.email, p.city, p.state, p.pincode, p.drugLicenseNumber, p.id]
      .filter(Boolean).some((v) => String(v).toLowerCase().includes(q))
  })

  const openDetail = async (p: Pharmacy) => {
    setDetailOpen(true)
    setDetail(null)
    setDetailError(null)
    setDetailId(p.id)
    setInvVisible(20)
    setDetailLoading(true)
    try {
      const raw = await api.get<any>(`/pharmacies/${p.id}`)
      if (!raw?.pharmacy) throw new Error(t('common.error'))
      const sum = raw.summary ?? {}
      setDetail({
        pharmacy: { ...raw.pharmacy, name: raw.pharmacy.name || p.name, address: raw.pharmacy.address || '' },
        inventory: safeArr<InventoryRow>(raw.inventory).filter((x) => x && x.id)
          .map((x) => ({ ...x, quantity: safeNum(x.quantity), sellingPrice: safeNum(x.sellingPrice) })),
        summary: {
          totalSkus: safeNum(sum.totalSkus), inStock: safeNum(sum.inStock),
          lowStock: safeNum(sum.lowStock), nearExpiry: safeNum(sum.nearExpiry),
        },
      })
    } catch (e) {
      setDetailError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      setDetailLoading(false)
    }
  }

  const submitVerify = async (p: Pharmacy, status: 'APPROVED' | 'REJECTED') => {
    if (submitRef.current) return
    submitRef.current = true
    setSubmitting(true)
    try {
      await api.post(`/admin/pharmacies/${p.id}/verify`, { status })
      toast.success(t(status === 'APPROVED' ? 'admin4.pharmacies.approvedToast' : 'admin4.pharmacies.rejectedToast', { name: p.name }))
      // Update local state
      setPharmacies((prev) => prev.map((x) =>
        x.id === p.id ? { ...x, verificationStatus: status, verifiedAt: status === 'APPROVED' ? new Date().toISOString() : null } : x
      ))
      setVerifying(null)
      setRejecting(null)
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      submitRef.current = false
      setSubmitting(false)
    }
  }

  const counts = {
    all: pharmacies.length,
    PENDING: pharmacies.filter((p) => p.verificationStatus === 'PENDING').length,
    APPROVED: pharmacies.filter((p) => p.verificationStatus === 'APPROVED').length,
    REJECTED: pharmacies.filter((p) => p.verificationStatus === 'REJECTED').length,
  }

  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      <AdminHero
        eyebrow={t('admin4.pharmacies.eyebrow')}
        title={t('admin.pharmacies')}
        sub={t('admin4.pharmacies.reviewAndVerifyPharmacyRegistrationsAcross')}
        value={fmtNumber(counts.PENDING)}
        valueLabel={t('admin6.pharmacies.pendingLabel')}
        action={(
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        )}
      >
        <div className="flex flex-wrap items-center gap-x-10 gap-y-5">
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-x-3 gap-y-4 sm:gap-x-8">
            <HeroStat label={t('admin6.pharmacies.tabAll')} value={counts.all} />
            <HeroStat label={t('settle.admin.approved')} value={counts.APPROVED} sub={counts.all > 0 ? t('admin6.pharmacies.approvedShare', { pct: Math.round((counts.APPROVED / counts.all) * 100) }) : undefined} />
            <HeroStat label={t('order.status.REJECTED')} value={counts.REJECTED} />
          </div>
          {counts.all > 0 && (
            <ProgressRing value={(counts.APPROVED / counts.all) * 100} size={84} tone="lime" label={`${Math.round((counts.APPROVED / counts.all) * 100)}%`} />
          )}
        </div>
      </AdminHero>

      <AdminLicenceQueue />

      {error && pharmacies.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
      <div className="relative min-w-0">
        <Search className="absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-sw-muted" aria-hidden="true" />
        <Input value={search} onChange={(e) => { setSearch(e.target.value); setVisible(30) }}
          placeholder={t('common.search')} aria-label={t('common.search')}
          className="rounded-full bg-sw-card ps-11 text-base" />
      </div>
      {total > pharmacies.length ? (
        <p className="text-sm font-semibold tabular-nums text-sw-muted" aria-live="polite">{pharmacies.length} / {total}</p>
      ) : null}
      <Segmented
        ariaLabel={t('admin.pharmacies')}
        value={tab}
        onChange={(v) => { setTab(v as TabKey); setVisible(30) }}
        options={[
          { value: 'all', label: t('admin6.pharmacies.tabAll'), badge: counts.all },
          { value: 'PENDING', label: t('order.payment.PENDING'), badge: counts.PENDING },
          { value: 'APPROVED', label: t('settle.admin.approved'), badge: counts.APPROVED },
          { value: 'REJECTED', label: t('order.status.REJECTED'), badge: counts.REJECTED },
        ]}
      />

      {loading && pharmacies.length === 0 ? (
        <SkeletonRows label={t('common.loading')} rows={6} />
      ) : error && pharmacies.length === 0 ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt
          kind="shield"
          title={tab === 'PENDING' ? t('admin4.pharmacies.noPending') : tab === 'all' ? t('admin4.pharmacies.noneYet') : t('admin4.pharmacies.noneInTab', { tab: tab.toLowerCase() })}
          sub={tab === 'PENDING' ? t('admin4.pharmacies.allReviewed') : t('admin4.pharmacies.willAppear')}
          action={search || tab !== 'all' ? (
            <Button variant="outline" className="min-h-12" onClick={() => { setSearch(''); setTab('all'); setVisible(30) }}>
              {t('v6.doc.common.clearSearch')}
            </Button>
          ) : undefined}
        />
      ) : (
        <>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.slice(0, visible).map((p) => (
            <Card
              key={p.id}
              onClick={() => openDetail(p)}
              className={`pressable cursor-pointer transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-sw-olive/60 hover:shadow-[0_16px_32px_-20px_rgb(7_39_28/0.45)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive motion-reduce:hover:translate-y-0 ${p.verificationStatus === 'PENDING' ? 'border-sw-lime bg-sw-cream' : ''}`}
            >
              <CardContent className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={(e) => { e.stopPropagation(); openDetail(p) }} className="flex min-h-12 items-center gap-1.5 break-words text-start text-lg font-bold text-sw-forest outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive">
                      <Store className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{p.name}
                    </button>
                    <div className="mt-0.5 flex items-center gap-1.5 break-words text-base text-sw-muted">
                      <User className="size-4 shrink-0" aria-hidden="true" />
                      {p.ownerName || p.user?.name || t('admin4.pharmacies.unknownOwner')}
                    </div>
                  </div>
                  <span className="flex shrink-0 flex-col items-end gap-1.5">
                    {verificationBadge(p.verificationStatus, t)}
                    {p.verificationStatus === 'PENDING' && <AgePill iso={p.createdAt} t={t} />}
                  </span>
                </div>

                <div className="space-y-1 text-sm">
                  <div className="text-sw-muted flex items-start gap-1.5">
                    <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
                    <span className="line-clamp-2">{p.address}{p.city ? `, ${p.city}` : ''}{p.pincode ? ` — ${p.pincode}` : ''}</span>
                  </div>
                  {p.drugLicenseNumber && (
                    <div className="text-sw-muted flex items-center gap-1.5">
                      <FileBadge className="h-3 w-3 shrink-0" /> {t('admin4.pharmacies.licenseLabel')} {p.drugLicenseNumber}
                    </div>
                  )}
                  {p.verifiedAt && (
                    <div className="text-sw-muted flex items-center gap-1.5">
                      <Calendar className="h-3 w-3 shrink-0" /> {t('admin4.pharmacies.verifiedOn', { date: fmtDate(p.verifiedAt) })}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-sw-hairline">
                  <div className="flex items-center gap-1 text-sm">
                    {p.rating > 0 ? (
                      <span className="inline-flex items-center gap-1 text-base font-bold tabular-nums text-sw-forest">
                        <Star className="size-4 fill-sw-lime text-sw-olive" aria-hidden="true" />
                        {p.rating.toFixed(1)}
                      </span>
                    ) : (
                      <span className="text-sw-muted">{t('admin4.pharmacies.noRating')}</span>
                    )}
                    <span className="text-sw-muted">• {t('admin4.pharmacies.kmRadius', { n: p.serviceRadiusKm })}</span>
                  </div>
                </div>

                {p.verificationStatus === 'PENDING' && (
                  <div className="flex items-center gap-6 pt-1" onClick={(e) => e.stopPropagation()}>
                    <Button
                      size="sm"
                      className="flex-1 min-h-12"
                      onClick={(e) => { e.stopPropagation(); setVerifying(p) }}
                      disabled={submitting}
                      aria-label={t('admin4.pharmacies.approveName', { name: p.name })}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('admin.approve')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 min-h-12 border-destructive/50 bg-transparent text-destructive hover:bg-destructive/10"
                      onClick={(e) => { e.stopPropagation(); setRejecting(p) }}
                      disabled={submitting}
                      aria-label={t('admin4.pharmacies.rejectName', { name: p.name })}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {t('admin.reject')}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
        <LoadMore shown={Math.min(visible, filtered.length)} total={filtered.length}
          label={t('common.viewAll')} onMore={() => setVisible((v) => v + 30)} />
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-2xl">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pe-10 text-2xl font-bold tracking-tight text-sw-forest">
              <Store className="h-5 w-5 text-sw-olive" />
              {detail?.pharmacy.name || t('phreg.s2.title')}
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">{t('admin4.pharmacies.fullRegistrationAndInventorySnapshot')}</DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex items-center justify-center py-8 text-sw-muted gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />{t('admin4.pharmacies.loadingDetails')}</div>
          ) : detailError ? (
            <ErrorState message={detailError} onRetry={() => { const p = pharmacies.find((x) => x.id === detailId); if (p) void openDetail(p) }} />
          ) : detail ? (
            <div className="space-y-4">
              {/* Pharmacy info */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-card border border-sw-hairline p-3 space-y-1.5">
                  <div className="text-sm font-bold text-sw-muted">{t('phreg.steps.owner')}</div>
                  <div className="text-base">{detail.pharmacy.ownerName || detail.pharmacy.user?.name || '—'}</div>
                  <div className="text-sm text-sw-muted">{detail.pharmacy.user?.email}</div>
                  {detail.pharmacy.user?.phone && <div className="text-sm text-sw-muted tabular-nums">{formatPhoneIN(detail.pharmacy.user.phone)}</div>}
                </div>
                <div className="rounded-card border border-sw-hairline p-3 space-y-1.5">
                  <div className="text-sm font-bold text-sw-muted">{t('admin4.dashboard.verification')}</div>
                  <div>{verificationBadge(detail.pharmacy.verificationStatus, t)}</div>
                  {detail.pharmacy.verifiedAt && (
                    <div className="text-sm text-sw-muted">{t('admin4.pharmacies.verifiedOn', { date: fmtDateTime(detail.pharmacy.verifiedAt) })}</div>
                  )}
                </div>
                <div className="rounded-card border border-sw-hairline p-3 space-y-1 sm:col-span-2">
                  <div className="text-sm font-bold text-sw-muted">{t('pat.address')}</div>
                  <div className="text-base flex items-start gap-1.5">
                    <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>
                      {detail.pharmacy.address}
                      {[detail.pharmacy.city, detail.pharmacy.state, detail.pharmacy.pincode].filter(Boolean).join(', ')}
                    </span>
                  </div>
                  {detail.pharmacy.drugLicenseNumber && (
                    <div className="text-sm text-sw-muted flex items-center gap-1.5 mt-1">
                      <FileBadge className="h-3 w-3" /> {t('admin4.pharmacies.drugLicenseLabel')} {detail.pharmacy.drugLicenseNumber}
                    </div>
                  )}
                  {detail.pharmacy.operatingHours && (
                    <div className="text-sm text-sw-muted mt-1">{t('admin4.pharmacies.hoursLabel')} {detail.pharmacy.operatingHours}</div>
                  )}
                </div>
              </div>

              {/* Inventory summary */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-5 border-y border-sw-hairline py-5 sm:grid-cols-4">
                <div className="min-w-0">
                  <div className="text-sm font-bold uppercase tracking-[0.06em] text-sw-muted">{t('pro3.pharm.totalSkus')}</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-sw-forest">{detail.summary.totalSkus}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold uppercase tracking-[0.06em] text-sw-muted">{t('pat.inStock')}</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-sw-forest">{detail.summary.inStock}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold uppercase tracking-[0.06em] text-sw-muted">{t('pat.lowStock')}</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-sw-forest">{detail.summary.lowStock}</div>
                </div>
                <div className="min-w-0 text-destructive">
                  <div className="text-sm font-bold uppercase tracking-[0.06em] text-sw-muted">{t('pat.nearExpiry')}</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-sw-forest">{detail.summary.nearExpiry}</div>
                </div>
              </div>

              {detail.summary.totalSkus > 0 && (
                <BarRow
                  label={t('pat.inStock')}
                  value={`${detail.summary.inStock}/${detail.summary.totalSkus}`}
                  pct={(detail.summary.inStock / detail.summary.totalSkus) * 100}
                  sub={t('admin6.pharmacies.stockNote', { low: detail.summary.lowStock, expiry: detail.summary.nearExpiry })}
                />
              )}

              {/* Inventory list */}
              {detail.inventory.length > 0 && (
                <div className="rounded-card border border-sw-hairline">
                  <ul className="divide-y divide-sw-hairline">
                    {detail.inventory.slice(0, invVisible).map((inv) => (
                      <li key={inv.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-base text-sw-forest">{inv.medicine?.name || t('admin4.common.unknown')}</span>
                          {inv.medicine?.manufacturer && <span className="block text-sm text-sw-muted">{inv.medicine.manufacturer}</span>}
                        </span>
                        <span className="tabular-nums text-base text-sw-muted">{t('admin4.pharmacies.qtyCount', { n: inv.quantity })} · {formatINR(paiseOf(inv.sellingPrice))}</span>
                        <StatusBadge status={inv.availabilityStatus} />
                        <span className="text-sm text-sw-muted">
                          {t('admin4.pharmacies.expiryLabel')} {inv.expiryDate ? fmtDate(inv.expiryDate) : '—'}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {detail.inventory.length > invVisible && (
                    <button type="button" onClick={() => setInvVisible((v) => v + 20)} className="flex min-h-12 w-full items-center justify-center border-t text-base font-bold text-sw-forest">
                      {t('common.viewAll')} ({invVisible}/{detail.inventory.length})
                    </button>
                  )}
                </div>
              )}

              {detail.pharmacy.verificationStatus === 'PENDING' && (
                <div className="flex items-center gap-6 pt-1">
                  <Button
                    size="sm"
                    className="min-h-12 flex-1"
                    onClick={() => {
                      setDetailOpen(false)
                      setVerifying(detail.pharmacy)
                    }}
                    disabled={submitting}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {t('admin.approve')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-12 flex-1 border-destructive/50 bg-transparent text-destructive hover:bg-destructive/10"
                    onClick={() => {
                      setDetailOpen(false)
                      setRejecting(detail.pharmacy)
                    }}
                    disabled={submitting}
                  >
                    <XCircle className="h-4 w-4" />
                    {t('admin.reject')}
                  </Button>
                </div>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Approve confirmation */}
      <AlertDialog open={!!verifying} onOpenChange={(o) => !submitting && setVerifying(null)}>
        <AlertDialogContent className="ph-sec ph-dialog rounded-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight text-sw-forest">
              <ShieldCheck className="h-5 w-5 text-sw-olive" />{t('admin4.pharmacies.approvePharmacy')}</AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('admin4.pharmacies.approveConfirm')} <strong>{verifying?.name}</strong>?
              {t('admin4.pharmacies.approveConfirmNote')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting} className="min-h-12 rounded-full px-6 text-base font-bold">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => verifying && submitVerify(verifying, 'APPROVED')}
              disabled={submitting}
              className="min-h-12 rounded-full bg-sw-forest px-6 text-base font-bold text-sw-cream hover:bg-sw-forest-deep"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {t('admin.approve')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reject confirmation */}
      <AlertDialog open={!!rejecting} onOpenChange={(o) => !submitting && setRejecting(null)}>
        <AlertDialogContent className="ph-sec ph-dialog rounded-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight text-sw-forest">
              <AlertCircle className="h-5 w-5 text-destructive" />{t('admin4.pharmacies.rejectPharmacy')}</AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('admin4.pharmacies.rejectConfirm')} <strong>{rejecting?.name}</strong>?
              {t('admin4.pharmacies.rejectConfirmNote')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting} className="min-h-12 rounded-full px-6 text-base font-bold">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => rejecting && submitVerify(rejecting, 'REJECTED')}
              disabled={submitting}
              className="min-h-12 rounded-full bg-destructive px-6 text-base font-bold text-destructive-foreground hover:opacity-90"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
              {t('admin.reject')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
