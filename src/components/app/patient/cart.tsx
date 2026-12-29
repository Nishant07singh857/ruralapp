'use client'

import * as React from 'react'
import { useAppStore, MAX_CART_QTY, type CartItem } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api, paiseOf } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { buildCheckoutPlan, couponTargetGroup } from '@/lib/checkout-plan'
import { useCheckoutFees } from '@/lib/checkout-fees-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'
import {
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  Store,
  Tag,
  X,
  Pill,
  Truck,
  IndianRupee,
  Percent,
} from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'

import { EmptyArt, ScreenHead, StepJourney, useInFlightGuard, ShowMore, tOr } from './kit'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'

// All money is integer PAISE (API/DB unit). Fees are PER PHARMACY order
// and come from the server config (GET /checkout/fees via
// useCheckoutFees) so the displayed total matches the charged total.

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
  const guard = useInFlightGuard()
  const setView = useAppStore((s) => s.setView)
  const cart = useAppStore((s) => s.cart)
  const updateCartQty = useAppStore((s) => s.updateCartQty)
  const removeFromCart = useAppStore((s) => s.removeFromCart)
  const restoreCartItem = useAppStore((s) => s.restoreCartItem)
  const clearCart = useAppStore((s) => s.clearCart)

  const [coupon, setCoupon] = React.useState('')
  const [appliedCoupon, setAppliedCoupon] = React.useState<ValidateResult | null>(null)
  const [validating, setValidating] = React.useState(false)
  const [suggestions, setSuggestions] = React.useState<CouponSuggestion[]>([])
  const { confirm, confirmDialog } = useConfirm()
  const [showAllCoupons, setShowAllCoupons] = React.useState(false)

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

  // HIGH-20: totals = sum of per-pharmacy order totals (delivery/platform/
  // GST per pharmacy), coupon allocated to one pharmacy order only and
  // validated against that group's subtotal. Cart assumes DELIVERY
  // (checkout default); pickup removes delivery fees there.
  const planGroups = React.useMemo(
    () =>
      groups.map((g) => ({
        pharmacyId: g.pharmacyId,
        pharmacyName: g.pharmacyName,
        items: g.items.map(({ item }) => ({
          medicineId: item.medicineId,
          medicineName: item.medicineName,
          quantity: item.quantity,
          pricePaise: paiseOf(item.price),
        })),
      })),
    [groups],
  )
  const couponTarget = React.useMemo(() => couponTargetGroup(planGroups), [planGroups])
  const couponGroupSubtotal = couponTarget
    ? couponTarget.items.reduce((sum, it) => sum + it.pricePaise * it.quantity, 0)
    : 0
  const discount = appliedCoupon?.valid ? paiseOf(appliedCoupon.discountAmount) : 0
  const fees = useCheckoutFees()
  const plan = React.useMemo(
    () =>
      buildCheckoutPlan(planGroups, {
        fulfilmentType: 'DELIVERY',
        checkoutKey: 'cart-display',
        couponDiscountPaise: discount,
        fees,
      }),
    [planGroups, discount, fees],
  )
  const subtotal = plan.medicineTotalPaise
  const deliveryFee = plan.deliveryFeePaise
  const platformFee = plan.platformFeePaise
  const gst = plan.gstPaise
  const total = plan.totalPaise
  const hasRxItems = cart.some((it) => it.prescriptionRequired)

  // Load coupon suggestions
  const loadSuggestions = React.useCallback(async () => {
    if (subtotal === 0) return
    try {
      const d = await api.get<{ items: CouponSuggestion[] }>(`/coupons?cartTotal=${subtotal}`)
      setSuggestions(Array.isArray(d.items) ? d.items : [])
    } catch (e) {
      // Silent — best-effort
    }
  }, [subtotal])

  React.useEffect(() => {
    if (cart.length > 0) loadSuggestions()
  }, [cart.length, loadSuggestions])

  // Re-validate applied coupon when cart changes. Sequence guard: a
  // slow earlier response must not overwrite a newer cart state.
  const couponSeqRef = React.useRef(0)
  React.useEffect(() => {
    if (!appliedCoupon?.valid) return
    const code = appliedCoupon.coupon?.code
    if (!code) return
    const seq = ++couponSeqRef.current
    api.post<ValidateResult>('/coupons/validate', {
      code,
      cartTotal: couponGroupSubtotal,
      pharmacyId: couponTarget?.pharmacyId,
    }).then((res) => {
      if (seq !== couponSeqRef.current) return
      if (res.valid) setAppliedCoupon(res)
      else {
        setAppliedCoupon(null)
        toast.info(t('pat.couponRemoved'))
      }
    }).catch(() => {
      // Network hiccup: keep the coupon; checkout re-validates.
    })
    // appliedCoupon identity changes on every validate; keying on the
    // subtotal + code is the intended trigger.
  }, [couponGroupSubtotal, appliedCoupon?.coupon?.code])

  const applyCoupon = async () => {
    const code = coupon.trim().toUpperCase()
    if (!code) {
      toast.error(t('pat.enterCoupon'))
      return
    }
    if (!guard.tryStart('setValidating')) return
    setValidating(true)
    try {
      const res = await api.post<ValidateResult>('/coupons/validate', {
        code,
        cartTotal: couponGroupSubtotal,
        pharmacyId: couponTarget?.pharmacyId,
      })
      if (res.valid) {
        setAppliedCoupon(res)
        toast.success(t('coupon.applied', { desc: res.coupon?.description || code }))
      } else {
        toast.error(t('coupon.invalid'))
        setAppliedCoupon(null)
      }
    } catch (e) {
      toast.error(friendlyError(e, t('coupon.validateError')))
    } finally {
      guard.end('setValidating'); setValidating(false)
    }
  }

  const applySuggestion = async (s: CouponSuggestion) => {
    setCoupon(s.code)
    if (!guard.tryStart('setValidating')) return
    setValidating(true)
    try {
      const res = await api.post<ValidateResult>('/coupons/validate', {
        code: s.code,
        cartTotal: couponGroupSubtotal,
        pharmacyId: couponTarget?.pharmacyId,
      })
      if (res.valid) {
        setAppliedCoupon(res)
        toast.success(t('coupon.applied', { desc: s.description || s.code }))
      } else {
        toast.error(t('coupon.invalid'))
      }
    } catch (e) {
      toast.error(friendlyError(e, t('coupon.validateError')))
    } finally {
      guard.end('setValidating'); setValidating(false)
    }
  }

  const goCheckout = () => {
    const code = appliedCoupon?.valid ? appliedCoupon.coupon?.code : undefined
    setView('checkout', code ? { couponCode: code } : undefined)
  }

  const removeCoupon = () => {
    setAppliedCoupon(null)
    setCoupon('')
  }

  // Keys pending in i18n packs (reported): fall back to English until the
  // pack lands, never show a raw key.
  const tx = (key: string, fallback: string, vars?: Record<string, string | number>) => {
    const v = t(key, vars)
    return v === key ? fallback : v
  }
  const maxQtyNote = tx('pat2.cart.maxQty', `Maximum ${MAX_CART_QTY} per medicine`, { max: MAX_CART_QTY })

  const removeItem = (idx: number, item: CartItem) => {
    removeFromCart(idx)
    toast(tx('pat2.cart.removed', `Removed ${item.medicineName}`, { name: item.medicineName }), {
      duration: 5000,
      action: {
        label: tx('common.undo', 'Undo'),
        onClick: () => restoreCartItem(idx, item),
      },
    })
  }

  if (cart.length === 0) {
    return (
      <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
        <ScreenHead eyebrow={t('pat2.cart.eyebrow')} title={t('pat2.cart.title')} accent={t('pat2.cart.accent')} />
        <EmptyArt
          kind="box"
          title={t('cart.empty')}
          sub={t('pat2.cart.emptyMsg')}
          action={<ArrowButton onClick={() => setView('find-medicine')}>{t('home.findMedicine')}</ArrowButton>}
        />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-44 text-sw-ink sm:space-y-8 min-[600px]:pb-32 lg:pb-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>{t('pat2.cart.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">{t('pat2.cart.title')} <span className="text-sw-olive">{t('pat2.cart.accent')}</span></h1>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="min-h-12 rounded-full px-4"
          onClick={async () => {
            if (!await confirm(t('pat.clearCartConfirm'), { destructive: true })) return
            const snapshot = cart
            clearCart()
            setAppliedCoupon(null)
            toast.success(t('pat.cartCleared'), {
              duration: 6000,
              action: {
                label: tx('common.undo', 'Undo'),
                onClick: () => useAppStore.setState({ cart: snapshot }),
              },
            })
          }}
        >
          <Trash2 className="h-5 w-5" />{t('pat.clearCart')}</Button>
      </div>

      {confirmDialog}
      <StepJourney steps={[t('pat6.step.cart'), t('pat6.step.checkout'), t('pat6.step.done')]} current={0} />

      {hasRxItems && (
        <div className="flex items-start gap-3 rounded-card bg-sw-mint p-5 text-base leading-relaxed text-sw-forest" role="alert">
          <Pill className="mt-0.5 h-6 w-6 shrink-0 text-sw-forest" aria-hidden />
          <span>
            {t('gate.cartWarn')}
          </span>
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-3">
        {/* Items */}
        <div className="space-y-5 lg:col-span-2">
          {groups.map((g) => (
            <Card key={g.pharmacyId}>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
                  <Store className="h-5 w-5 text-sw-olive" aria-hidden />
                  {g.pharmacyName}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {g.items.map(({ item, idx }) => (
                  <div
                    key={`${item.pharmacyId}-${item.medicineName}-${idx}`}
                    className="flex flex-wrap items-center gap-4 rounded-card border border-sw-hairline p-4 sm:flex-nowrap"
                  >
                    {/* Gradient tile stands in for the medicine photo (no image field in cart data). */}
                    <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-card bg-sw-mint text-sw-forest"><Pill className="h-8 w-8" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-base font-semibold text-sw-ink">
                        {item.medicineName}
                        {item.prescriptionRequired && (
                          <span className="rounded-full bg-destructive/10 px-2.5 py-1 text-sm font-bold text-destructive">Rx</span>
                        )}
                      </div>
                      <div className="mt-1 text-sm text-sw-muted">
                        {item.pharmacyName} • <Currency amount={item.price} /> {t('pat2.cart.perUnit')}
                      </div>
                      {item.mrp && item.mrp > item.price && (
                        <div className="mt-1 text-sm font-medium text-success">{t('pat.save')}<Currency amount={(item.mrp - item.price) * item.quantity} />{t('pat.vsMrp')}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 rounded-full bg-sw-sage p-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-12 w-12 rounded-full bg-sw-card"
                        onClick={() => updateCartQty(idx, item.quantity - 1)}
                        disabled={item.quantity <= 1}
                        aria-label={t('pat.decreaseQty')}
                      >
                        <Minus className="h-5 w-5" />
                      </Button>
                      <span className="w-8 text-center text-base font-semibold tabular-nums">{item.quantity}</span>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-12 w-12 rounded-full bg-sw-card"
                        onClick={() => updateCartQty(idx, item.quantity + 1)}
                        disabled={item.quantity >= MAX_CART_QTY}
                        aria-label={t('pat.increaseQty')}
                        aria-describedby={item.quantity >= MAX_CART_QTY ? `cart-maxqty-${idx}` : undefined}
                      >
                        <Plus className="h-5 w-5" />
                      </Button>
                    </div>
                    {item.quantity >= MAX_CART_QTY && (
                      <p id={`cart-maxqty-${idx}`} className="w-full text-sm font-medium text-sw-muted sm:w-auto">
                        {maxQtyNote}
                      </p>
                    )}
                    <div className="ms-auto text-end">
                      <div className="text-lg font-semibold tabular-nums text-sw-forest">
                        <Currency amount={item.price * item.quantity} />
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="min-h-12 min-w-12 text-sw-muted hover:text-destructive"
                      onClick={() => removeItem(idx, item)}
                      aria-label={t('pat2.cart.remove', { name: item.medicineName })}
                    >
                      <Trash2 className="h-5 w-5" />
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}

          {/* Coupon suggestions */}
          {suggestions.length > 0 && !appliedCoupon?.valid && (
            <Card variant="sage">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base font-semibold text-sw-forest">
                  <Pill className="h-5 w-5 text-sw-olive" aria-hidden />
                  {t('coupon.suggestions')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {(showAllCoupons ? suggestions : suggestions.slice(0, 4)).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => applySuggestion(s)}
                    disabled={validating}
                    className="flex min-h-16 w-full flex-wrap items-center gap-3 rounded-card border sm:rounded-full border-sw-hairline bg-sw-card p-3 ps-4 text-start transition-colors hover:border-sw-olive hover:bg-sw-mint"
                  >
                    <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                      {s.type === 'PERCENTAGE' ? <Percent className="h-5 w-5" /> :
                        s.type === 'FREE_DELIVERY' ? <Truck className="h-5 w-5" /> :
                        <IndianRupee className="h-5 w-5" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-mono text-base font-semibold">{s.code}</div>
                      <div className="text-sm text-sw-muted truncate">{s.description}</div>
                    </div>
                    {s.minOrder > 0 && (
                      <Badge variant="outline" className={`text-sm shrink-0 ${subtotal >= paiseOf(s.minOrder) ? 'text-success bg-sw-mint border-sw-hairline' : 'text-warning bg-sw-mint border-sw-hairline'}`}>
                        {subtotal >= paiseOf(s.minOrder) ? t('pat2.cart.applies') : t('pat2.cart.minOrder', { amount: formatINR(paiseOf(s.minOrder)) })}
                      </Badge>
                    )}
                  </button>
                ))}
                <ShowMore shown={showAllCoupons ? suggestions.length : Math.min(4, suggestions.length)}
                  total={suggestions.length} onMore={() => setShowAllCoupons(true)}
                  label={tOr(t, 'pat2.common.showMore', 'Show more')}
                  countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(4, suggestions.length)} of ${suggestions.length}`, { shown: Math.min(4, suggestions.length), total: suggestions.length })} />
              </CardContent>
            </Card>
          )}
        </div>

        {/* Summary */}
        <div className="lg:col-span-1">
          <Card variant="mint" className="p-focal-mint border-0 shadow-none lg:sticky lg:top-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
                <ShoppingBag className="h-5 w-5 text-sw-forest" aria-hidden />
                {t('pat.orderSummary')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2.5 text-base">
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('cart.subtotal')}</span>
                  <span><Currency amount={subtotal} /></span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('cart.delivery')}</span>
                  <span>{deliveryFee > 0 ? <Currency amount={deliveryFee} /> : t('pat2.common.free')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('cart.platform')}</span>
                  <span><Currency amount={platformFee} /></span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('cart.tax')}</span>
                  <span><Currency amount={gst} /></span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-success">
                    <span>{t('cart.discount')}</span>
                    <span>-<Currency amount={discount} /></span>
                  </div>
                )}
              </div>

              <Separator />

              {/* Coupon */}
              {appliedCoupon?.valid ? (
                <div className="flex items-center justify-between rounded-full bg-sw-card px-4 py-2 text-base font-medium text-success">
                  <span className="flex items-center gap-1.5">
                    <Tag className="h-5 w-5" />
                    {t('pat2.cart.applied', { code: appliedCoupon.coupon?.code ?? '' })}
                  </span>
                  <Button size="icon" variant="ghost" className="min-h-12 min-w-12 shrink-0" onClick={removeCoupon} aria-label={t('pat.removeCoupon')}>
                    <X className="h-5 w-5" />
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  {/* scroll-mb-44! : focus scroll must clear the fixed CTA
                      bar + bottom nav (! beats the unlayered global
                      input scroll-margin in globals-base.css) */}
                  <Input
                    value={coupon}
                    onChange={(e) => setCoupon(e.target.value.toUpperCase())}
                    placeholder={t('cart.coupon')}
                    aria-label={t('cart.coupon')}
                    className="scroll-mb-44! font-mono uppercase"
                    onKeyDown={(e) => { if (e.key === 'Enter') applyCoupon() }}
                  />
                  <Button size="sm" variant="outline" className="min-h-14 shrink-0" onClick={applyCoupon} loading={validating}>
                    {t('cart.apply')}
                  </Button>
                </div>
              )}

              <div className="flex items-end justify-between gap-3 border-t border-sw-hairline pt-4">
                <span className="text-base font-medium text-sw-forest">{t('cart.total')}</span>
                <span className="text-3xl font-semibold tabular-nums tracking-tight text-sw-forest"><Currency amount={total} /></span>
              </div>

              <ArrowButton className="hidden w-full justify-between lg:inline-flex" onClick={goCheckout}>
                <span>{t('cart.checkout')}</span>
                <span className="tabular-nums"><Currency amount={total} /></span>
              </ArrowButton>

              {suggestions.length === 0 && (
                <p className="text-center text-sm text-sw-muted">{t('pat.addItemsCoupons')}</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Scroll-clear spacer: last content clears the fixed CTA + nav */}
      <div aria-hidden className="h-24 lg:hidden" />
      {/* Sticky CTA (phone/tablet) — same handler as the summary CTA */}
      <div className="fixed inset-x-3 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-40 min-[600px]:bottom-3 rounded-sheet border border-sw-hairline bg-sw-card/90 p-2 shadow-[0_18px_40px_-18px_rgb(11_61_42/0.4)] backdrop-blur-xl lg:hidden">
        <ArrowButton className="w-full justify-between" onClick={goCheckout}>
          <span>{t('cart.checkout')}</span>
          <span className="tabular-nums"><Currency amount={total} /></span>
        </ArrowButton>
      </div>
    </div>
  )
}
