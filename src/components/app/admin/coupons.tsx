'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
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
  Sparkles, RefreshCw, Plus, Pencil, Power, Loader2, Tag, History,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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

const emptyForm: CouponForm = {
  code: '',
  description: '',
  type: 'PERCENTAGE',
  value: '10',
  maxDiscount: '',
  minOrder: '0',
  validFrom: new Date().toISOString().slice(0, 10),
  validUntil: '',
  usageLimit: '100',
  perUserLimit: '1',
  pharmacyId: '',
  category: 'GENERAL',
  active: true,
}

export function AdminCouponsView() {
  const t = useT()
  const [coupons, setCoupons] = React.useState<Coupon[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<Coupon | null>(null)
  const [form, setForm] = React.useState<CouponForm>(emptyForm)
  const [saving, setSaving] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const d = await api.get<{ items: Coupon[]; total: number }>('/admin/coupons')
      setCoupons(d.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setDialogOpen(true)
  }

  const openEdit = (c: Coupon) => {
    setEditing(c)
    setForm({
      id: c.id,
      code: c.code,
      description: c.description || '',
      type: c.type as any,
      // Form fields are rupees; API values are paise (except PERCENTAGE value = percent-points)
      value: String(c.type === 'FLAT' ? paiseToRupees(c.value) : c.value),
      maxDiscount: c.maxDiscount != null ? String(paiseToRupees(c.maxDiscount)) : '',
      minOrder: String(paiseToRupees(c.minOrder)),
      validFrom: new Date(c.validFrom).toISOString().slice(0, 10),
      validUntil: c.validUntil ? new Date(c.validUntil).toISOString().slice(0, 10) : '',
      usageLimit: String(c.usageLimit),
      perUserLimit: String(c.perUserLimit),
      pharmacyId: c.pharmacyId || '',
      category: (c.category as any) || 'GENERAL',
      active: c.active,
    })
    setDialogOpen(true)
  }

  const save = async () => {
    if (!form.code.trim()) return toast.error(t('admin4.coupons.couponCodeIsRequired'))
    setSaving(true)
    try {
      const body: any = {
        code: form.code.trim().toUpperCase(),
        description: form.description || null,
        type: form.type,
        value: form.type === 'FLAT' ? Number(toPaise(parseFloat(form.value || '0'))) : parseFloat(form.value || '0'),
        maxDiscount: form.maxDiscount ? Number(toPaise(parseFloat(form.maxDiscount))) : null,
        minOrder: Number(toPaise(parseFloat(form.minOrder || '0'))),
        validFrom: form.validFrom ? new Date(form.validFrom).toISOString() : new Date().toISOString(),
        validUntil: form.validUntil ? new Date(form.validUntil).toISOString() : null,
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
      setDialogOpen(false)
      load()
    } catch (e: any) {
      toast.error(e?.message || t('admin4.coupons.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async (c: Coupon) => {
    try {
      await api.patch('/admin/coupons', { id: c.id, active: !c.active })
      toast.success(t(c.active ? 'admin4.coupons.deactivated' : 'admin4.coupons.activated', { code: c.code }))
      load()
    } catch (e: any) {
      toast.error(e?.message || t('admin4.coupons.toggleFailed'))
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  const activeCount = coupons.filter((c) => c.active).length
  const totalRedemptions = coupons.reduce((sum, c) => sum + (c.redemptions || 0), 0)

  const stats = [
    { label: t('admin4.coupons.totalCoupons'), value: coupons.length, icon: Tag, color: 'bg-sw-mint text-sw-forest' },
    { label: t('coupon.active'), value: activeCount, icon: Power, color: 'bg-sw-mint text-sw-forest' },
    { label: t('admin4.coupons.totalRedemptions'), value: totalRedemptions, icon: History, color: 'bg-sw-mint text-sw-forest' },
    { label: t('admin4.coupons.categories'), value: new Set(coupons.map((c) => c.category)).size, icon: Sparkles, color: 'bg-sw-mint text-sw-forest' },
  ]

  return (
    <div className="space-y-6 pb-6 text-sw-ink">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('admin4.coupons.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            {t('coupon.title')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('coupon.subtitle')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-6xl font-medium tabular-nums tracking-tight text-sw-forest">{activeCount}</span><span className="text-lg text-sw-muted">{t('admin4.coupons.queueLabel')}</span></p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <Button arrowChip onClick={openCreate}>
            <Plus className="h-4 w-4" />
            {t('coupon.create')}
          </Button>
        </div>
      </section>

      {/* Stats */}
      {coupons.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {stats.map((s, i) => (
            <Card key={i}>
              <CardContent className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] text-sw-muted line-clamp-1">{s.label}</span>
                  <span className={`flex size-11 shrink-0 items-center justify-center rounded-full ${s.color}`}>
                    <s.icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{s.value}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {coupons.length === 0 ? (
        <EmptyState
          icon={Tag}
          title={t('coupon.noCoupons')}
          actionLabel={t('coupon.create')}
          onAction={openCreate}
        />
      ) : (
        <>
          {/* Ledger rows — card rows at every width, never h-scroll */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {coupons.map((c) => (
              <Card key={c.id}>
                <CardContent className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 break-all font-mono text-lg font-semibold tracking-wide text-sw-forest">
                        <Tag className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />
                        {c.code}
                      </div>
                      {c.description && <div className="text-[13px] text-sw-muted mt-0.5">{c.description}</div>}
                    </div>
                    <Badge variant={c.active ? 'default' : 'secondary'} className="text-[13px] shrink-0">
                      {c.active ? t('coupon.active') : t('coupon.inactive')}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[13px] text-sw-muted">
                    <div>{t('admin4.coupons.type')}<span className="text-sw-ink"><TypeBadge type={c.type} /></span></div>
                    <div>{t('admin4.coupons.minOrder')}<span className="text-sw-ink"><Currency amount={c.minOrder} /></span></div>
                    <div>{t('admin4.coupons.used')}<span className="text-sw-ink">{c.usageCount}/{c.usageLimit}</span></div>
                    <div>{t('admin4.coupons.redemptions')}<span className="text-sw-ink">{c.redemptions || 0}</span></div>
                    <div>{t('admin4.coupons.valueLabel')}: <span className="text-sw-ink">{c.type === 'PERCENTAGE' ? `${c.value}%` : c.type === 'FLAT' ? <Currency amount={c.value} /> : t('admin4.coupons.free')}</span>{c.maxDiscount != null && c.type === 'PERCENTAGE' ? <> · {t('admin4.coupons.maxLabel')} <Currency amount={c.maxDiscount} /></> : null}</div>
                    <div>{t('admin4.coupons.validUntilLabel')}: <span className="text-sw-ink">{c.validUntil ? new Date(c.validUntil).toLocaleDateString() : t('admin4.coupons.noExpiry')}</span></div>
                    {c.category && <div>{t('admin4.common.category')}: <Badge variant="outline" className="text-[13px]">{t(`coupon.category.${c.category}`)}</Badge></div>}
                  </div>
                  <div className="flex gap-2 border-t border-sw-hairline pt-3">
                    <Button size="sm" variant="outline" className="min-h-12 flex-1" onClick={() => openEdit(c)}>
                      <Pencil className="size-5" aria-hidden="true" /> {t('coupon.edit')}
                    </Button>
                    <Button size="sm" variant="outline" className="min-h-12 flex-1" onClick={() => toggleActive(c)} aria-label={t('coupon.toggleActive')} aria-pressed={c.active}>
                      <Power className={`size-5 ${c.active ? 'text-sw-olive' : 'text-sw-muted'}`} aria-hidden="true" />
                      {c.active ? t('admin4.coupons.deactivate') : t('admin4.coupons.activate')}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Create / Edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto rounded-[1.75rem]">
          <DialogHeader>
            <DialogTitle className="pe-10 text-2xl font-medium tracking-tight text-sw-forest">{editing ? t('coupon.edit') : t('coupon.create')}</DialogTitle>
            <DialogDescription className="text-base text-sw-muted">
              {editing ? t('admin4.coupons.editing', { code: editing.code }) : t('admin4.coupons.createNew')}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="coupon-code">{t('coupon.code')} *</Label>
                <Input
                  id="coupon-code"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  className="font-mono uppercase tracking-wide"
                  placeholder="SWASTH10"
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
                  id="coupon-value"
                  value={form.value}
                  onChange={(e) => setForm({ ...form, value: e.target.value })}
                  inputMode="numeric"
                  disabled={form.type === 'FREE_DELIVERY'}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coupon-max">{t('coupon.maxDiscount')}</Label>
                <Input
                  id="coupon-max"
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
                  id="coupon-min"
                  value={form.minOrder}
                  onChange={(e) => setForm({ ...form, minOrder: e.target.value })}
                  inputMode="numeric"
                />
              </div>
            </div>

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
                  value={form.validUntil}
                  onChange={(e) => setForm({ ...form, validUntil: e.target.value })}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="coupon-limit">{t('coupon.usageLimit')}</Label>
                <Input
                  id="coupon-limit"
                  value={form.usageLimit}
                  onChange={(e) => setForm({ ...form, usageLimit: e.target.value })}
                  inputMode="numeric"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coupon-per">{t('coupon.perUserLimit')}</Label>
                <Input
                  id="coupon-per"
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
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" className="min-h-12 flex-1 sm:flex-none">{t('common.cancel')}</Button>
            </DialogClose>
            <Button arrowChip onClick={save} disabled={saving} className="min-h-12 flex-1 sm:flex-none">
              {saving ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
              {editing ? t('common.save') : t('coupon.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function TypeBadge({ type }: { type: string }) {
  const t = useT()
  if (type === 'PERCENTAGE') return <Badge variant="outline" className="text-[13px] bg-sw-mint text-sw-forest border-sw-hairline">{t('admin4.coupons.percentage')}</Badge>
  if (type === 'FLAT') return <Badge variant="outline" className="text-[13px] bg-sw-mint text-sw-forest border-sw-hairline">{t('admin4.coupons.flat')}</Badge>
  if (type === 'FREE_DELIVERY') return <Badge variant="outline" className="text-[13px] bg-sw-mint text-sw-forest border-sw-hairline">{t('coupon.type.FREE_DELIVERY')}</Badge>
  return <Badge variant="outline" className="text-[13px]">{type}</Badge>
}
