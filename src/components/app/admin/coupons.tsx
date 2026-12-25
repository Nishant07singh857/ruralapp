'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm, LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { AdminHero, HeroStat, BarRow, SkeletonRows, KpiGrid, safeNum, safeArr, LoadMore, RefreshError } from './shared'
import { StatHero } from '@/components/design/stat-hero'
import { Segmented } from '@/components/design/segmented'
import { EmptyArt } from '@/components/design/empty-art'
import { api } from '@/lib/api-client'
import { toPaise, paiseToRupees } from '@/lib/money'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose,
} from '@/components/ui/dialog'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Sparkles, RefreshCw, Plus, Pencil, Power, Loader2, Tag, History, Search,
} from 'lucide-react'
import { ErrorState, Currency } from '@/components/app/common/states'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { validateCouponForm } from '@/components/app/common/validate'
import { fmtDate, fmtNumber } from '@/components/app/common/format-date'

interface Coupon {
  id: string
  code: string
  description: string | null
  type: string // PERCENTAGE | FLAT | FREE_DELIVERY
  value: number
  maxDiscount: number | null
  minOrder: number
  validFrom: string
  validUntil: string | null
  usageLimit: number
  usageCount: number
  perUserLimit: number
  active: boolean
  pharmacyId: string | null
  category: string | null
  redemptions?: number
  createdAt: string
}

interface CouponForm {
  id?: string
  code: string
  description: string
  type: 'PERCENTAGE' | 'FLAT' | 'FREE_DELIVERY'
  value: string
  maxDiscount: string
  minOrder: string
  validFrom: string
  validUntil: string
  usageLimit: string
  perUserLimit: string
  pharmacyId: string
  category: 'NEW_USER' | 'DELIVERY' | 'REFERRAL' | 'GENERAL'
  active: boolean
}

function localDateInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const emptyForm: CouponForm = {
  code: '',
  description: '',
  type: 'PERCENTAGE',
  value: '10',
  maxDiscount: '',
  minOrder: '0',
  validFrom: localDateInput(new Date()),
  validUntil: '',
  usageLimit: '100',
  perUserLimit: '1',
  pharmacyId: '',
  category: 'GENERAL',
  active: true,
}

export function AdminCouponsView() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const [coupons, setCoupons] = React.useState<Coupon[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<Coupon | null>(null)
  const [form, setForm] = React.useState<CouponForm>(emptyForm)
  const [saving, setSaving] = React.useState(false)
  const [activeFilter, setActiveFilter] = React.useState('all')
  const [search, setSearch] = React.useState('')
  const [visible, setVisible] = React.useState(30)
  const [togglingId, setTogglingId] = React.useState<string | null>(null)
  const loadRef = React.useRef(false)
  const saveRef = React.useRef(false)
  const toggleRef = React.useRef<string | null>(null)
  // Long form draft (create + edit), session only, cleared on save.
  React.useEffect(() => {
    if (!dialogOpen) return
    try { sessionStorage.setItem('admin-coupon-draft', JSON.stringify({ form, editingId: editing?.id ?? null })) } catch { /* ignore */ }
  }, [dialogOpen, form, editing])
  const restoreDraft = (editingId: string | null): CouponForm | null => {
    try {
      const raw = sessionStorage.getItem('admin-coupon-draft')
      if (!raw) return null
      const d = JSON.parse(raw)
      if ((d?.editingId ?? null) !== editingId || !d?.form) return null
      return { ...emptyForm, ...d.form }
    } catch { return null }
  }

  const load = React.useCallback(async () => {
    if (loadRef.current) return
    loadRef.current = true
    setLoading(true)
    setError(null)
    try {
      const d = await api.get<{ items: Coupon[]; total: number }>('/admin/coupons')
      setCoupons(safeArr<Coupon>(d?.items).filter((c) => c && c.id).map((c) => ({
        ...c, code: c.code || '—', value: safeNum(c.value), minOrder: safeNum(c.minOrder),
        usageLimit: safeNum(c.usageLimit), usageCount: safeNum(c.usageCount),
        redemptions: safeNum(c.redemptions),
      })))
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      loadRef.current = false
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const openCreate = () => {
    setEditing(null)
    setForm(restoreDraft(null) ?? { ...emptyForm, validFrom: localDateInput(new Date()) })
    setFormError(null)
    setDialogOpen(true)
  }

  const openEdit = (c: Coupon) => {
    setEditing(c)
    const draft = restoreDraft(c.id)
    if (draft) { setForm(draft); setFormError(null); setDialogOpen(true); return }
    const from = new Date(c.validFrom)
    const until = c.validUntil ? new Date(c.validUntil) : null
    setForm({
      id: c.id,
      code: c.code,
      description: c.description || '',
      type: c.type as any,
      // Form fields are rupees; API values are paise (except PERCENTAGE value = percent-points)
      value: String(c.type === 'FLAT' ? paiseToRupees(c.value) : c.value),
      maxDiscount: c.maxDiscount != null ? String(paiseToRupees(c.maxDiscount)) : '',
      minOrder: String(paiseToRupees(c.minOrder)),
      validFrom: Number.isFinite(from.getTime()) ? localDateInput(from) : localDateInput(new Date()),
      validUntil: until && Number.isFinite(until.getTime()) ? localDateInput(until) : '',
      usageLimit: String(c.usageLimit),
      perUserLimit: String(c.perUserLimit),
      pharmacyId: c.pharmacyId || '',
      category: (c.category as any) || 'GENERAL',
      active: c.active,
    })
    setDialogOpen(true)
  }

  const [formError, setFormError] = React.useState<string | null>(null)
  const save = async () => {
    if (saveRef.current) return
    const problem = validateCouponForm(form)
    if (problem) {
      setFormError(problem === 'code' ? t('admin4.coupons.couponCodeIsRequired') : t('common.error'))
      toast.error(problem === 'code' ? t('admin4.coupons.couponCodeIsRequired') : t('common.error'))
      return
    }
    setFormError(null)
    if (editing && !await confirm(`${form.code.trim().toUpperCase()} — ${t('common.edit')}?`)) return
    saveRef.current = true
    setSaving(true)
    try {
      const body: any = {
        code: form.code.trim().toUpperCase(),
        description: form.description || null,
        type: form.type,
        value: form.type === 'FREE_DELIVERY' ? 0 : form.type === 'FLAT' ? Number(toPaise(parseFloat(form.value || '0'))) : parseFloat(form.value || '0'),
        maxDiscount: form.maxDiscount ? Number(toPaise(parseFloat(form.maxDiscount))) : null,
        minOrder: Number(toPaise(parseFloat(form.minOrder || '0'))),
        validFrom: form.validFrom ? new Date(`${form.validFrom}T00:00:00`).toISOString() : new Date().toISOString(),
        validUntil: form.validUntil ? new Date(`${form.validUntil}T23:59:59`).toISOString() : null,
        usageLimit: parseInt(form.usageLimit || '100', 10),
        perUserLimit: parseInt(form.perUserLimit || '1', 10),
        pharmacyId: form.pharmacyId || null,
        category: form.category,
        active: form.active,
      }
      if (editing) {
        body.id = editing.id
        await api.patch('/admin/coupons', body)
        toast.success(t('admin4.coupons.couponUpdated'))
      } else {
        await api.post('/admin/coupons', body)
        toast.success(t('admin4.coupons.couponCreated'))
      }
      try { sessionStorage.removeItem('admin-coupon-draft') } catch { /* ignore */ }
      setDialogOpen(false)
      load()
    } catch (e) {
      toast.error(friendlyError(e, t('admin4.coupons.saveFailed')))
    } finally {
      saveRef.current = false
      setSaving(false)
    }
  }

  const toggleActive = async (c: Coupon) => {
    if (toggleRef.current) return
    if (!await confirm(`${c.code} — ${t(c.active ? 'admin4.coupons.deactivated' : 'admin4.coupons.activated', { code: c.code })}?`, { destructive: c.active })) return
    toggleRef.current = c.id
    setTogglingId(c.id)
    try {
      await api.patch('/admin/coupons', { id: c.id, active: !c.active })
      toast.success(t(c.active ? 'admin4.coupons.deactivated' : 'admin4.coupons.activated', { code: c.code }))
      load()
    } catch (e) {
      toast.error(friendlyError(e, t('admin4.coupons.toggleFailed')))
    } finally {
      toggleRef.current = null
      setTogglingId(null)
    }
  }

  if (loading && coupons.length === 0) return (
    <div className="space-y-4 pb-6">
      <div aria-hidden className="h-56 animate-pulse rounded-sheet bg-sw-forest motion-reduce:animate-none" />
      <SkeletonRows label={t('common.loading')} rows={5} />
    </div>
  )
  if (error && coupons.length === 0) return <ErrorState message={error} onRetry={load} />

  const filteredCoupons = coupons.filter((c) => {
    if (activeFilter !== 'all' && (activeFilter === 'active') !== c.active) return false
    const q = search.trim().toLowerCase()
    return !q || [c.code, c.description, c.category, c.type].filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q))
  })
  const activeCount = coupons.filter((c) => c.active).length
  const totalRedemptions = coupons.reduce((sum, c) => sum + (c.redemptions || 0), 0)


  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      {confirmDialog}
      <AdminHero
        eyebrow={t('admin4.coupons.eyebrow')}
        title={t('coupon.title')}
        sub={t('coupon.subtitle')}
        value={fmtNumber(activeCount)}
        valueLabel={t('admin6.coupons.activeLabel')}
        action={(
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
              <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
              <span className="hidden sm:inline">{t('common.refresh')}</span>
            </Button>
            <Button arrowChip onClick={openCreate}>
              <Plus className="h-4 w-4" />
              {t('coupon.create')}
            </Button>
          </div>
        )}
      >
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <HeroStat label={t('admin4.coupons.totalCoupons')} value={coupons.length} />
          <HeroStat label={t('coupon.active')} value={activeCount} />
          <HeroStat label={t('admin4.coupons.totalRedemptions')} value={totalRedemptions} />
          <HeroStat label={t('admin4.coupons.categories')} value={new Set(coupons.map((c) => c.category).filter(Boolean)).size} />
        </div>
      </AdminHero>

      {coupons.length > 0 && (
        <KpiGrid>
          <StatHero label={t('admin4.coupons.totalCoupons')} value={coupons.length} icon={<Tag aria-hidden />} tone="forest" />
          <StatHero label={t('coupon.active')} value={activeCount} icon={<Power aria-hidden />} tone="mint" sub={coupons.length > 0 ? t('admin6.coupons.activeShare', { pct: Math.round((activeCount / coupons.length) * 100) }) : undefined} />
          <StatHero label={t('admin4.coupons.totalRedemptions')} value={totalRedemptions} icon={<History aria-hidden />} />
          <StatHero label={t('admin4.coupons.categories')} value={new Set(coupons.map((c) => c.category).filter(Boolean)).size} icon={<Sparkles aria-hidden />} tone="mint" />
        </KpiGrid>
      )}

      {error && coupons.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
      {coupons.length > 0 && (
        <div className="relative min-w-0">
          <Search className="absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-sw-muted" aria-hidden="true" />
          <Input value={search} onChange={(e) => { setSearch(e.target.value); setVisible(30) }}
            placeholder={t('common.search')} aria-label={t('common.search')}
            className="rounded-full bg-sw-card ps-11 text-base" />
        </div>
      )}
      {coupons.length > 0 && (
        <div className="max-w-md">
          <Segmented
            ariaLabel={t('coupon.active')}
            value={activeFilter}
            onChange={(v) => { setActiveFilter(v); setVisible(30) }}
            options={[
              { value: 'all', label: t('admin6.pharmacies.tabAll'), badge: coupons.length },
              { value: 'active', label: t('coupon.active'), badge: activeCount },
              { value: 'inactive', label: t('coupon.inactive'), badge: coupons.length - activeCount },
            ]}
          />
        </div>
      )}

      {coupons.length === 0 ? (
        <EmptyArt
          kind="box"
          title={t('coupon.noCoupons')}
          action={<Button arrowChip onClick={openCreate}>{t('coupon.create')}</Button>}
        />
      ) : filteredCoupons.length === 0 ? (
        <EmptyArt kind="search" title={t('coupon.noCoupons')}
          action={(
            <Button variant="outline" className="min-h-12" onClick={() => { setSearch(''); setActiveFilter('all'); setVisible(30) }}>
              {t('v6.doc.common.clearSearch')}
            </Button>
          )} />
      ) : (
        <>
          {/* Ledger rows — card rows at every width, never h-scroll */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredCoupons.slice(0, visible).map((c) => (
              <Card key={c.id} className={`relative overflow-hidden transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_32px_-20px_rgb(7_39_28/0.45)] motion-reduce:hover:translate-y-0 ${c.active ? '' : ''}`}>
                <span aria-hidden className={`absolute inset-y-0 start-0 w-2 ${c.active ? 'bg-sw-lime' : 'bg-sw-hairline'}`} />
                <CardContent className="space-y-2 ps-6">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 break-all font-mono text-lg font-bold tracking-wide text-sw-forest">
                        <Tag className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />
                        {c.code}
                      </div>
                      {c.description && <div className="text-sm text-sw-muted mt-0.5">{c.description}</div>}
                    </div>
                    <Badge variant={c.active ? 'default' : 'secondary'} className="text-sm shrink-0">
                      {c.active ? t('coupon.active') : t('coupon.inactive')}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-sm text-sw-muted">
                    <div>{t('admin4.coupons.type')}<span className="text-sw-ink"><TypeBadge type={c.type} /></span></div>
                    <div>{t('admin4.coupons.minOrder')}<span className="text-sw-ink"><Currency amount={c.minOrder} /></span></div>
                    <div>{t('admin4.coupons.used')}<span className="text-sw-ink">{c.usageCount}/{c.usageLimit}</span></div>
                    <div>{t('admin4.coupons.redemptions')}<span className="text-sw-ink">{c.redemptions || 0}</span></div>
                    <div>{t('admin4.coupons.valueLabel')}: <span className="text-sw-ink">{c.type === 'PERCENTAGE' ? `${c.value}%` : c.type === 'FLAT' ? <Currency amount={c.value} /> : t('admin4.coupons.free')}</span>{c.maxDiscount != null && c.type === 'PERCENTAGE' ? <> · {t('admin4.coupons.maxLabel')} <Currency amount={c.maxDiscount} /></> : null}</div>
                    <div>{t('admin4.coupons.validUntilLabel')}: <span className="text-sw-ink">{c.validUntil ? fmtDate(c.validUntil) : t('admin4.coupons.noExpiry')}</span></div>
                    {c.category && <div>{t('admin4.common.category')}: <Badge variant="outline" className="text-sm">{t(`coupon.category.${c.category}`)}</Badge></div>}
                  </div>
                  <BarRow
                    label={t('admin4.coupons.used')}
                    value={`${c.usageCount}/${c.usageLimit}`}
                    pct={c.usageLimit > 0 ? (c.usageCount / c.usageLimit) * 100 : 0}
                    tone={c.usageLimit > 0 && c.usageCount / c.usageLimit >= 0.9 ? 'danger' : 'olive'}
                    sub={c.validUntil ? t('admin6.coupons.validUntil', { date: fmtDate(c.validUntil) }) : undefined}
                  />
                  <div className="flex gap-2 border-t border-dashed border-sw-hairline pt-3">
                    <Button size="sm" variant="outline" className="min-h-12 flex-1" onClick={() => openEdit(c)}>
                      <Pencil className="size-5" aria-hidden="true" /> {t('coupon.edit')}
                    </Button>
                    <Button size="sm" variant="outline" className="min-h-12 flex-1" disabled={togglingId !== null} aria-busy={togglingId === c.id || undefined} onClick={() => toggleActive(c)} aria-label={t('coupon.toggleActive')} aria-pressed={c.active}>
                      <Power className={`size-5 ${c.active ? 'text-sw-olive' : 'text-sw-muted'}`} aria-hidden="true" />
                      {c.active ? t('admin4.coupons.deactivate') : t('admin4.coupons.activate')}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          <LoadMore shown={Math.min(visible, filteredCoupons.length)} total={filteredCoupons.length}
            label={t('common.viewAll')} onMore={() => setVisible((v) => v + 30)} />
        </>
      )}

      {/* Create / Edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!saveRef.current) setDialogOpen(o) }}>
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-w-lg max-h-[90dvh] overflow-y-auto rounded-card">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="pe-10 text-2xl font-bold tracking-tight text-sw-forest">{editing ? t('coupon.edit') : t('coupon.create')}</DialogTitle>
            <DialogDescription className="text-base text-sw-muted">
              {editing ? t('admin4.coupons.editing', { code: editing.code }) : t('admin4.coupons.createNew')}
            </DialogDescription>
          </DialogHeader>

          {/* 11 fields in 2 headed sections (48-term audit):
              Discount = what the customer gets, Terms = when/how
              often it can be used. Headings reuse existing keys
              (cart.discount / footer.terms); ideal dedicated keys
              coupon.section.discount + coupon.section.terms. */}
          <form className="grid gap-3 py-2" onSubmit={(e) => { e.preventDefault(); void save() }}>
            <h3 className="pt-1 text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('coupon.section.discount')}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="coupon-code">{t('coupon.code')} *</Label>
                <Input
                  id="coupon-code"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  className="font-mono uppercase tracking-wide"
                  placeholder="SWASTH10" maxLength={32} autoComplete="off"
                  disabled={!!editing}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coupon-type">{t('coupon.type')}</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v as any })}>
                  <SelectTrigger id="coupon-type" className="w-full rounded-full bg-sw-card px-5 text-base"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PERCENTAGE">{t('coupon.type.PERCENTAGE')}</SelectItem>
                    <SelectItem value="FLAT">{t('coupon.type.FLAT')}</SelectItem>
                    <SelectItem value="FREE_DELIVERY">{t('coupon.type.FREE_DELIVERY')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="coupon-desc">{t('pro3.lab.description')}</Label>
              <Input
                id="coupon-desc"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder={t('admin4.coupons.10OffForNewUsers')}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="coupon-value">{t('coupon.value')}</Label>
                <Input
                  id="coupon-value" type="number" min={0} step="any"
                  value={form.value}
                  onChange={(e) => setForm({ ...form, value: e.target.value })}
                  inputMode="numeric"
                  disabled={form.type === 'FREE_DELIVERY'}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coupon-max">{t('coupon.maxDiscount')}</Label>
                <Input
                  id="coupon-max" type="number" min={0} step="any"
                  value={form.maxDiscount}
                  onChange={(e) => setForm({ ...form, maxDiscount: e.target.value })}
                  inputMode="numeric"
                  disabled={form.type !== 'PERCENTAGE'}
                  placeholder="—"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coupon-min">{t('coupon.minOrder')}</Label>
                <Input
                  id="coupon-min" type="number" min={0} step="any"
                  value={form.minOrder}
                  onChange={(e) => setForm({ ...form, minOrder: e.target.value })}
                  inputMode="numeric"
                />
              </div>
            </div>

            <h3 className="border-t border-sw-hairline pt-4 text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('coupon.section.terms')}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="coupon-from">{t('coupon.validFrom')}</Label>
                <Input
                  id="coupon-from"
                  type="date"
                  value={form.validFrom}
                  onChange={(e) => setForm({ ...form, validFrom: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coupon-until">{t('coupon.validUntil')}</Label>
                <Input
                  id="coupon-until"
                  type="date"
                  min={form.validFrom && form.validFrom > localDateInput(new Date()) ? form.validFrom : localDateInput(new Date())}
                  value={form.validUntil}
                  onChange={(e) => setForm({ ...form, validUntil: e.target.value })}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="coupon-limit">{t('coupon.usageLimit')}</Label>
                <Input
                  id="coupon-limit" type="number" min={0} step="any"
                  value={form.usageLimit}
                  onChange={(e) => setForm({ ...form, usageLimit: e.target.value })}
                  inputMode="numeric"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coupon-per">{t('coupon.perUserLimit')}</Label>
                <Input
                  id="coupon-per" type="number" min={0} step="any"
                  value={form.perUserLimit}
                  onChange={(e) => setForm({ ...form, perUserLimit: e.target.value })}
                  inputMode="numeric"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="coupon-category">{t('coupon.category')}</Label>
              <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v as any })}>
                <SelectTrigger id="coupon-category" className="w-full rounded-full bg-sw-card px-5 text-base"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="GENERAL">{t('coupon.category.GENERAL')}</SelectItem>
                  <SelectItem value="NEW_USER">{t('coupon.category.NEW_USER')}</SelectItem>
                  <SelectItem value="DELIVERY">{t('coupon.category.DELIVERY')}</SelectItem>
                  <SelectItem value="REFERRAL">{t('coupon.category.REFERRAL')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex min-h-12 items-center gap-3 rounded-full bg-sw-sage px-4">
              <Switch
                id="coupon-active"
                checked={form.active}
                onCheckedChange={(v) => setForm({ ...form, active: v })}
              />
              <Label htmlFor="coupon-active" className="cursor-pointer">
                {form.active ? t('coupon.active') : t('coupon.inactive')}
              </Label>
            </div>

          {formError ? <p role="alert" className="text-base font-bold text-destructive">{formError}</p> : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={saving} className="min-h-12 flex-1 sm:flex-none">{t('common.cancel')}</Button>
            </DialogClose>
            <Button arrowChip type="submit" disabled={saving} aria-busy={saving || undefined} className="min-h-12 flex-1 sm:flex-none">
              {saving ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
              {editing ? t('common.save') : t('coupon.create')}
            </Button>
          </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function TypeBadge({ type }: { type: string }) {
  const t = useT()
  if (type === 'PERCENTAGE') return <Badge variant="outline" className="text-sm bg-sw-mint text-sw-forest border-sw-hairline">{t('admin4.coupons.percentage')}</Badge>
  if (type === 'FLAT') return <Badge variant="outline" className="text-sm bg-sw-mint text-sw-forest border-sw-hairline">{t('admin4.coupons.flat')}</Badge>
  if (type === 'FREE_DELIVERY') return <Badge variant="outline" className="text-sm bg-sw-mint text-sw-forest border-sw-hairline">{t('coupon.type.FREE_DELIVERY')}</Badge>
  return <Badge variant="outline" className="text-sm">{type}</Badge>
}
