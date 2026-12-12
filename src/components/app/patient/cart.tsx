'use client'

import * as React from 'react'
import { useAppStore, type CartItem } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api, paiseOf } from '@/lib/api-client'
import { formatINR, percentOfPaise, sumPaise } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'
import {
  Trash2, Plus, Minus, ShoppingBag, Store, ShoppingCart, Tag, ArrowRight, X, Loader2, Sparkles, Truck, IndianRupee, Percent,
} from 'lucide-react'
import { EmptyState, Currency } from '@/components/app/common/states'
import { toast } from 'sonner'

// All money is integer PAISE (API/DB unit). Fees: ₹30 delivery, ₹10 platform.
const DELIVERY_FEE_PAISE = 3000
const PLATFORM_FEE_PAISE = 1000
const GST_PERCENT = 5

interface Grouped {
  pharmacyId: string
  pharmacyName: string
  items: { item: CartItem; idx: number }[]
}

interface CouponSuggestion {
  id: string
  code: string
  description: string | null
  type: string
  value: number
  maxDiscount: number | null
  minOrder: number
  category: string | null
  applicable: boolean
}

interface ValidateResult {
  valid: boolean
  discountAmount: number
  message: string
  coupon?: {
    id: string
    code: string
    type: string
    value: number
    description: string
    minOrder: number
    maxDiscount: number | null
    category: string | null
  }
}

export function CartView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const cart = useAppStore((s) => s.cart)
  const updateCartQty = useAppStore((s) => s.updateCartQty)
  const removeFromCart = useAppStore((s) => s.removeFromCart)
  const clearCart = useAppStore((s) => s.clearCart)

  const [coupon, setCoupon] = React.useState('')
  const [appliedCoupon, setAppliedCoupon] = React.useState<ValidateResult | null>(null)
  const [validating, setValidating] = React.useState(false)
  const [suggestions, setSuggestions] = React.useState<CouponSuggestion[]>([])

  // Group items by pharmacy
  const groups: Grouped[] = React.useMemo(() => {
    const map = new Map<string, Grouped>()
    cart.forEach((item, idx) => {
      let g = map.get(item.pharmacyId)
      if (!g) {
        g = { pharmacyId: item.pharmacyId, pharmacyName: item.pharmacyName, items: [] }
        map.set(item.pharmacyId, g)
      }
      g.items.push({ item, idx })
    })
    return Array.from(map.values())
  }, [cart])

  // Cart item price/mrp are paise (from the API). Integer paise math only.
  const subtotal = Number(sumPaise(cart.map((it) => paiseOf(it.price) * it.quantity)))
  const deliveryFee = cart.length > 0 ? DELIVERY_FEE_PAISE : 0
  const platformFee = cart.length > 0 ? PLATFORM_FEE_PAISE : 0
  const gst = Number(percentOfPaise(BigInt(subtotal), GST_PERCENT))
  const discount = appliedCoupon?.valid ? paiseOf(appliedCoupon.discountAmount) : 0
  const total = Math.max(0, subtotal + deliveryFee + platformFee + gst - discount)
  const hasRxItems = cart.some((it) => it.prescriptionRequired)

  // Load coupon suggestions
  const loadSuggestions = React.useCallback(async () => {
    if (subtotal === 0) return
    try {
      const d = await api.get<{ items: CouponSuggestion[] }>(`/coupons?cartTotal=${subtotal}`)
      setSuggestions(d.items || [])
    } catch (e: any) {
      // Silent — best-effort
    }
  }, [subtotal])

  React.useEffect(() => {
    if (cart.length > 0) loadSuggestions()
  }, [cart.length, loadSuggestions])

  // Re-validate applied coupon when cart changes
  React.useEffect(() => {
    if (!appliedCoupon?.valid) return
    const code = appliedCoupon.coupon?.code
    if (!code) return
    api.post<ValidateResult>('/coupons/validate', {
      code,
      cartTotal: subtotal,
      pharmacyId: groups[0]?.pharmacyId,
    }).then((res) => {
      if (res.valid) setAppliedCoupon(res)
      else setAppliedCoupon(null)
    }).catch(() => {
      // Silent — invalidation handled by user re-applying
    })
  }, [subtotal])

  const applyCoupon = async () => {
    const code = coupon.trim().toUpperCase()
    if (!code) {
      toast.error(t('pat.enterCoupon'))
      return
    }
    setValidating(true)
    try {
      const res = await api.post<ValidateResult>('/coupons/validate', {
        code,
        cartTotal: subtotal,
        pharmacyId: groups[0]?.pharmacyId,
      })
      if (res.valid) {
        setAppliedCoupon(res)
        toast.success(t('coupon.applied', { desc: res.coupon?.description || code }))
      } else {
        toast.error(res.message || t('coupon.invalid'))
        setAppliedCoupon(null)
      }
    } catch (e: any) {
      toast.error(e?.message || t('coupon.validateError'))
    } finally {
      setValidating(false)
    }
  }

  const applySuggestion = async (s: CouponSuggestion) => {
    setCoupon(s.code)
    setValidating(true)
    try {
      const res = await api.post<ValidateResult>('/coupons/validate', {
        code: s.code,
        cartTotal: subtotal,
        pharmacyId: groups[0]?.pharmacyId,
      })
      if (res.valid) {
        setAppliedCoupon(res)
        toast.success(t('coupon.applied', { desc: s.description || s.code }))
      } else {
        toast.error(res.message || t('coupon.invalid'))
      }
    } catch (e: any) {
      toast.error(e?.message || t('coupon.validateError'))
    } finally {
      setValidating(false)
    }
  }

  const removeCoupon = () => {
    setAppliedCoupon(null)
    setCoupon('')
  }

  if (cart.length === 0) {
    return (
      <div className="space-y-4 pb-4">
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <ShoppingCart className="h-5 w-5 text-primary" />
          {t('cart.title')}
        </h1>
        <EmptyState
          icon={ShoppingCart}
          title={t('cart.empty')}
          message="Find medicines and add them to your cart to get started."
          actionLabel={t('home.findMedicine')}
          onAction={() => setView('find-medicine')}
        />
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <ShoppingCart className="h-5 w-5 text-primary" />
          {t('cart.title')}
        </h1>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            clearCart()
            setAppliedCoupon(null)
            toast.success(t('pat.cartCleared'))
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />{t('pat.clearCart')}</Button>
      </div>

      {hasRxItems && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 p-3 text-sm" role="alert">
          {t('gate.cartWarn')}
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-4">
        {/* Items */}
        <div className="lg:col-span-2 space-y-4">
          {groups.map((g) => (
            <Card key={g.pharmacyId}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Store className="h-4 w-4 text-primary" />
                  {g.pharmacyName}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {g.items.map(({ item, idx }) => (
                  <div
                    key={`${item.pharmacyId}-${item.medicineName}-${idx}`}
                    className="flex items-center gap-3 rounded-lg border border-border/60 p-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm truncate flex items-center gap-2">
                        {item.medicineName}
                        {item.prescriptionRequired && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">Rx</span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {item.pharmacyName} • <Currency amount={item.price} /> / unit
                      </div>
                      {item.mrp && item.mrp > item.price && (
                        <div className="text-[11px] text-emerald-700 mt-0.5">{t('pat.save')}<Currency amount={(item.mrp - item.price) * item.quantity} />{t('pat.vsMrp')}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-11 w-11"
                        onClick={() => updateCartQty(idx, item.quantity - 1)}
                        disabled={item.quantity <= 1}
                        aria-label={t('pat.decreaseQty')}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </Button>
                      <span className="w-8 text-center text-sm tabular-nums">{item.quantity}</span>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-11 w-11"
                        onClick={() => updateCartQty(idx, item.quantity + 1)}
                        aria-label={t('pat.increaseQty')}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-sm">
                        <Currency amount={item.price * item.quantity} />
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="min-h-12 min-w-12 text-muted-foreground hover:text-destructive"
                      onClick={() => removeFromCart(idx)}
                      aria-label={`Remove ${item.medicineName}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}

          {/* Coupon suggestions */}
          {suggestions.length > 0 && !appliedCoupon?.valid && (
            <Card className="border-dashed">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  {t('coupon.suggestions')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {suggestions.slice(0, 4).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => applySuggestion(s)}
                    disabled={validating}
                    className="w-full text-left rounded-md border border-border/60 p-3 hover:border-primary/40 hover:bg-accent transition flex items-center gap-3"
                  >
                    <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      {s.type === 'PERCENTAGE' ? <Percent className="h-4 w-4" /> :
                        s.type === 'FREE_DELIVERY' ? <Truck className="h-4 w-4" /> :
                        <IndianRupee className="h-4 w-4" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-mono text-sm font-semibold">{s.code}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{s.description}</div>
                    </div>
                    {s.minOrder > 0 && (
                      <Badge variant="outline" className={`text-[10px] shrink-0 ${subtotal >= paiseOf(s.minOrder) ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-amber-700 bg-amber-50 border-amber-200'}`}>
                        {subtotal >= paiseOf(s.minOrder) ? 'Applies' : `Min ${formatINR(paiseOf(s.minOrder))}`}
                      </Badge>
                    )}
                  </button>
                ))}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Summary */}
        <div className="lg:col-span-1">
          <Card className="lg:sticky lg:top-4">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-primary" />
                Order summary
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('cart.subtotal')}</span>
                  <span><Currency amount={subtotal} /></span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('cart.delivery')}</span>
                  <span>{deliveryFee > 0 ? <Currency amount={deliveryFee} /> : 'Free'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('cart.platform')}</span>
                  <span><Currency amount={platformFee} /></span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('cart.tax')}</span>
                  <span><Currency amount={gst} /></span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>{t('cart.discount')}</span>
                    <span>-<Currency amount={discount} /></span>
                  </div>
                )}
              </div>

              <Separator />

              {/* Coupon */}
              {appliedCoupon?.valid ? (
                <div className="flex items-center justify-between rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-2 text-sm">
                  <span className="flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5" />
                    {appliedCoupon.coupon?.code} applied
                  </span>
                  <Button size="icon" variant="ghost" className="min-h-12 min-w-12 shrink-0" onClick={removeCoupon} aria-label={t('pat.removeCoupon')}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Input
                    value={coupon}
                    onChange={(e) => setCoupon(e.target.value.toUpperCase())}
                    placeholder={t('cart.coupon')}
                    aria-label={t('cart.coupon')}
                    className="font-mono uppercase"
                    onKeyDown={(e) => { if (e.key === 'Enter') applyCoupon() }}
                  />
                  <Button size="sm" variant="outline" onClick={applyCoupon} disabled={validating}>
                    {validating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    {t('cart.apply')}
                  </Button>
                </div>
              )}

              <div className="flex justify-between font-semibold text-base pt-1">
                <span>{t('cart.total')}</span>
                <span><Currency amount={total} /></span>
              </div>

              <Button
                className="w-full min-h-12 text-base"
                size="lg"
                onClick={() => {
                  const code = appliedCoupon?.valid ? appliedCoupon.coupon?.code : undefined;
                  setView('checkout', code ? { couponCode: code } : undefined);
                }}
              >
                {t('cart.checkout')}
                <ArrowRight className="h-4 w-4 ml-1" />
              </Button>

              <p className="text-[11px] text-muted-foreground text-center">
                {suggestions.length > 0 ? (
                  <>Try <span className="font-mono">{suggestions[0].code}</span> for savings.</>
                ) : (
                  <>{t('pat.addItemsCoupons')}</>
                )}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
