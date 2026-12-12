'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR, toPaise, paiseToRupees } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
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
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Sparkles, RefreshCw, Plus, Pencil, Power, Loader2, Tag, Percent, IndianRupee, Truck, History,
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
    if (!form.code.trim()) return toast.error('Coupon code is required')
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
        toast.success('Coupon updated')
      } else {
        await api.post('/admin/coupons', body)
        toast.success('Coupon created')
      }
      setDialogOpen(false)
      load()
    } catch (e: any) {
      toast.error(e?.message || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async (c: Coupon) => {
    try {
      await api.patch('/admin/coupons', { id: c.id, active: !c.active })
      toast.success(`${c.code} ${c.active ? 'deactivated' : 'activated'}`)
      load()
    } catch (e: any) {
      toast.error(e?.message || 'Toggle failed')
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  const activeCount = coupons.filter((c) => c.active).length
  const totalRedemptions = coupons.reduce((sum, c) => sum + (c.redemptions || 0), 0)

  const stats = [
    { label: 'Total coupons', value: coupons.length, icon: Tag, color: 'text-emerald-700 bg-emerald-50' },
    { label: 'Active', value: activeCount, icon: Power, color: 'text-teal-700 bg-teal-50' },
    { label: 'Total redemptions', value: totalRedemptions, icon: History, color: 'text-amber-700 bg-amber-50' },
    { label: 'Categories', value: new Set(coupons.map((c) => c.category)).size, icon: Sparkles, color: 'text-emerald-700 bg-emerald-50' },
  ]

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {t('coupon.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('coupon.subtitle')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label="Refresh coupons">
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            {t('coupon.create')}
          </Button>
        </div>
      </div>

      {/* Stats */}
      {coupons.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {stats.map((s, i) => (
            <Card key={i}>
              <CardContent className="p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground line-clamp-1">{s.label}</span>
                  <span className={`h-7 w-7 rounded-md flex items-center justify-center ${s.color}`}>
                    <s.icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="text-xl font-semibold tabular-nums">{s.value}</div>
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
          {/* Desktop table */}
          <Card className="hidden lg:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Value</TableHead>
                    <TableHead className="text-right">Min order</TableHead>
                    <TableHead className="text-right">Used / Limit</TableHead>
                    <TableHead>Valid until</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {coupons.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="font-mono font-semibold text-sm">{c.code}</div>
                        {c.description && (
                          <div className="text-[11px] text-muted-foreground line-clamp-1">{c.description}</div>
                        )}
                      </TableCell>
                      <TableCell>
                        <TypeBadge type={c.type} />
                      </TableCell>
                      <TableCell className="text-sm">
                        {c.type === 'PERCENTAGE' && <span className="inline-flex items-center gap-0.5"><Percent className="h-3 w-3" />{c.value}%</span>}
                        {c.type === 'FLAT' && <Currency amount={c.value} />}
                        {c.type === 'FREE_DELIVERY' && <span className="inline-flex items-center gap-0.5"><Truck className="h-3 w-3" />Free</span>}
                        {c.maxDiscount != null && c.type === 'PERCENTAGE' && (
                          <div className="text-[10px] text-muted-foreground">max <Currency amount={c.maxDiscount} /></div>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm">
                        <Currency amount={c.minOrder} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm">
                        {c.usageCount} / {c.usageLimit}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {c.validUntil ? new Date(c.validUntil).toLocaleDateString() : 'No expiry'}
                      </TableCell>
                      <TableCell>
                        {c.category && (
                          <Badge variant="outline" className="text-[11px]">{t(`coupon.category.${c.category}`)}</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={c.active ? 'default' : 'secondary'} className="text-[11px]">
                          {c.active ? t('coupon.active') : t('coupon.inactive')}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEdit(c)} aria-label={t('coupon.edit')}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() => toggleActive(c)}
                            aria-label={t('coupon.toggleActive')}
                          >
                            <Power className={`h-3.5 w-3.5 ${c.active ? 'text-emerald-600' : 'text-muted-foreground'}`} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Mobile cards */}
          <div className="lg:hidden grid gap-3">
            {coupons.map((c) => (
              <Card key={c.id}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold flex items-center gap-2">
                        <Tag className="h-3.5 w-3.5 text-primary" />
                        {c.code}
                      </div>
                      {c.description && <div className="text-xs text-muted-foreground mt-0.5">{c.description}</div>}
                    </div>
                    <Badge variant={c.active ? 'default' : 'secondary'} className="text-[10px] shrink-0">
                      {c.active ? t('coupon.active') : t('coupon.inactive')}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground">
                    <div>Type: <span className="text-foreground"><TypeBadge type={c.type} /></span></div>
                    <div>Min order: <span className="text-foreground"><Currency amount={c.minOrder} /></span></div>
                    <div>Used: <span className="text-foreground">{c.usageCount}/{c.usageLimit}</span></div>
                    <div>Redemptions: <span className="text-foreground">{c.redemptions || 0}</span></div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/40">
                    <Button size="sm" variant="outline" onClick={() => openEdit(c)}>
                      <Pencil className="h-3.5 w-3.5" /> {t('coupon.edit')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => toggleActive(c)} aria-label={t('coupon.toggleActive')}>
                      <Power className={`h-3.5 w-3.5 ${c.active ? 'text-emerald-600' : 'text-muted-foreground'}`} />
                      {c.active ? 'Deactivate' : 'Activate'}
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
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? t('coupon.edit') : t('coupon.create')}</DialogTitle>
            <DialogDescription>
              {editing ? `Editing ${editing.code}` : 'Create a new discount coupon.'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="coupon-code">{t('coupon.code')} *</Label>
                <Input
                  id="coupon-code"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  className="font-mono uppercase"
                  placeholder="SWASTH10"
                  disabled={!!editing}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coupon-type">{t('coupon.type')}</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v as any })}>
                  <SelectTrigger id="coupon-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PERCENTAGE">{t('coupon.type.PERCENTAGE')}</SelectItem>
                    <SelectItem value="FLAT">{t('coupon.type.FLAT')}</SelectItem>
                    <SelectItem value="FREE_DELIVERY">{t('coupon.type.FREE_DELIVERY')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="coupon-desc">Description</Label>
              <Input
                id="coupon-desc"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="10% off for new users"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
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

            <div className="grid grid-cols-2 gap-3">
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

            <div className="grid grid-cols-2 gap-3">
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
                <SelectTrigger id="coupon-category"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="GENERAL">{t('coupon.category.GENERAL')}</SelectItem>
                  <SelectItem value="NEW_USER">{t('coupon.category.NEW_USER')}</SelectItem>
                  <SelectItem value="DELIVERY">{t('coupon.category.DELIVERY')}</SelectItem>
                  <SelectItem value="REFERRAL">{t('coupon.category.REFERRAL')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-3 pt-1">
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
              <Button variant="outline">{t('common.cancel')}</Button>
            </DialogClose>
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              {editing ? t('common.save') : t('coupon.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function TypeBadge({ type }: { type: string }) {
  if (type === 'PERCENTAGE') return <Badge variant="outline" className="text-[11px] bg-teal-50 text-teal-800 border-teal-200">Percentage</Badge>
  if (type === 'FLAT') return <Badge variant="outline" className="text-[11px] bg-emerald-50 text-emerald-800 border-emerald-200">Flat</Badge>
  if (type === 'FREE_DELIVERY') return <Badge variant="outline" className="text-[11px] bg-amber-50 text-amber-800 border-amber-200">Free delivery</Badge>
  return <Badge variant="outline" className="text-[11px]">{type}</Badge>
}
