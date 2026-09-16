'use client'

import * as React from 'react'
import { useAppStore, type CartItem } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import {
  Trash2, Plus, Minus, ShoppingBag, Store, ShoppingCart, Tag, ArrowRight, X,
} from 'lucide-react'
import { EmptyState, Currency } from '@/components/app/common/states'
import { toast } from 'sonner'

const DELIVERY_FEE = 30
const PLATFORM_FEE = 10
const GST_RATE = 0.05
const COUPON_SWASTH10 = 'SWASTH10'

interface Grouped {
  pharmacyId: string
  pharmacyName: string
  items: { item: CartItem; idx: number }[]
}

export function CartView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const cart = useAppStore((s) => s.cart)
  const updateCartQty = useAppStore((s) => s.updateCartQty)
  const removeFromCart = useAppStore((s) => s.removeFromCart)
  const clearCart = useAppStore((s) => s.clearCart)

  const [coupon, setCoupon] = React.useState('')
  const [appliedCoupon, setAppliedCoupon] = React.useState<string | null>(null)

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

  const subtotal = cart.reduce((sum, it) => sum + it.price * it.quantity, 0)
  const hasDelivery = cart.length > 0 // For demo: assume default DELIVERY for any cart
  const deliveryFee = hasDelivery ? DELIVERY_FEE : 0
  const platformFee = cart.length > 0 ? PLATFORM_FEE : 0
  const gst = subtotal * GST_RATE
  const discount = appliedCoupon === COUPON_SWASTH10 ? subtotal * 0.1 : 0
  const total = Math.max(0, subtotal + deliveryFee + platformFee + gst - discount)

  const applyCoupon = () => {
    const code = coupon.trim().toUpperCase()
    if (!code) {
      toast.error('Enter a coupon code')
      return
    }
    if (code === COUPON_SWASTH10) {
      setAppliedCoupon(code)
      toast.success('Coupon applied — 10% off!')
    } else {
      toast.error('Invalid coupon. Try SWASTH10.')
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
            toast.success('Cart cleared')
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear cart
        </Button>
      </div>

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
                        <div className="text-[11px] text-emerald-700 mt-0.5">
                          Save <Currency amount={(item.mrp - item.price) * item.quantity} /> vs MRP
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => updateCartQty(idx, item.quantity - 1)}
                        disabled={item.quantity <= 1}
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </Button>
                      <span className="w-8 text-center text-sm tabular-nums">{item.quantity}</span>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => updateCartQty(idx, item.quantity + 1)}
                        aria-label="Increase quantity"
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
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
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
              {appliedCoupon ? (
                <div className="flex items-center justify-between rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-2 text-sm">
                  <span className="flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5" />
                    {appliedCoupon} applied
                  </span>
                  <Button size="icon" variant="ghost" className="h-6 w-6" onClick={removeCoupon} aria-label="Remove coupon">
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Input
                    value={coupon}
                    onChange={(e) => setCoupon(e.target.value)}
                    placeholder={t('cart.coupon')}
                    aria-label={t('cart.coupon')}
                  />
                  <Button size="sm" variant="outline" onClick={applyCoupon}>
                    {t('cart.apply')}
                  </Button>
                </div>
              )}

              <div className="flex justify-between font-semibold text-base pt-1">
                <span>{t('cart.total')}</span>
                <span><Currency amount={total} /></span>
              </div>

              <Button className="w-full" size="lg" onClick={() => setView('checkout')}>
                {t('cart.checkout')}
                <ArrowRight className="h-4 w-4 ml-1" />
              </Button>

              <p className="text-[11px] text-muted-foreground text-center">
                Try coupon <span className="font-mono">SWASTH10</span> for 10% off.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
