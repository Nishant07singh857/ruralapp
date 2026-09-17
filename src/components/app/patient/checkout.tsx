'use client'

import * as React from 'react'
import { useAppStore, type CartItem } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { ArrowLeft, Truck, Store, CreditCard, Loader2, FileText, CheckCircle2, ShieldCheck, Tag, X, IndianRupee } from 'lucide-react'
import { EmptyState, Currency } from '@/components/app/common/states'
import { toast } from 'sonner'

const DELIVERY_FEE = 30
const PLATFORM_FEE = 10
const GST_RATE = 0.05

interface Prescription {
  id: string
  doctorName: string | null
  issuedAt: string | null
  items: { medicineName: string }[]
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

export function CheckoutView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const cart = useAppStore((s) => s.cart)
  const clearCart = useAppStore((s) => s.clearCart)
  const viewParams = useAppStore((s) => s.viewParams)

  const [fulfilmentType, setFulfilmentType] = React.useState<'DELIVERY' | 'PICKUP'>('DELIVERY')
  const [deliveryAddress, setDeliveryAddress] = React.useState('')
  const [deliveryPincode, setDeliveryPincode] = React.useState('')
  const [paymentMethod, setPaymentMethod] = React.useState<'UPI' | 'CARD' | 'NETBANKING' | 'COD'>('UPI')
  const [prescriptionId, setPrescriptionId] = React.useState('')
  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [couponCode, setCouponCode] = React.useState(viewParams.couponCode || '')
  const [couponResult, setCouponResult] = React.useState<ValidateResult | null>(null)
  const [validating, setValidating] = React.useState(false)
  const [placing, setPlacing] = React.useState(false)

  React.useEffect(() => {
    if (cart.length === 0) {
      // Don't redirect immediately; show empty state below
    }
    api.get<{ items: Prescription[] }>('/prescriptions')
      .then((d) => setPrescriptions(d.items || []))
      .catch(() => {})
  }, [cart.length])

  // Group items by pharmacy
  const groups = React.useMemo(() => {
    const map = new Map<string, { pharmacyId: string; pharmacyName: string; items: CartItem[] }>()
    cart.forEach((item) => {
      let g = map.get(item.pharmacyId)
      if (!g) {
        g = { pharmacyId: item.pharmacyId, pharmacyName: item.pharmacyName, items: [] }
        map.set(item.pharmacyId, g)
      }
      g.items.push(item)
    })
    return Array.from(map.values())
  }, [cart])

  const subtotal = cart.reduce((sum, it) => sum + it.price * it.quantity, 0)
  const deliveryFee = fulfilmentType === 'DELIVERY' && cart.length > 0 ? DELIVERY_FEE : 0
  const platformFee = cart.length > 0 ? PLATFORM_FEE : 0
  const gst = subtotal * GST_RATE
  const discount = couponResult?.valid ? couponResult.discountAmount : 0
  const total = Math.max(0, subtotal + deliveryFee + platformFee + gst - discount)

  // Validate coupon whenever code or cart changes (debounced)
  React.useEffect(() => {
    const code = couponCode.trim().toUpperCase()
    if (!code || subtotal <= 0) {
      setCouponResult(null)
      return
    }
    const tm = setTimeout(async () => {
      setValidating(true)
      try {
        const res = await api.post<ValidateResult>('/coupons/validate', {
          code,
          cartTotal: subtotal,
          pharmacyId: groups[0]?.pharmacyId,
        })
        setCouponResult(res)
      } catch (e: any) {
        setCouponResult({ valid: false, discountAmount: 0, message: e?.message || 'Validation failed' })
      } finally {
        setValidating(false)
      }
    }, 400)
    return () => clearTimeout(tm)
  }, [couponCode, subtotal, fulfilmentType, groups])

  const placeOrder = async () => {
    if (cart.length === 0) return
    if (fulfilmentType === 'DELIVERY' && !deliveryAddress.trim()) {
      toast.error('Please enter a delivery address')
      return
    }
    if (fulfilmentType === 'DELIVERY' && !/^\d{6}$/.test(deliveryPincode.trim())) {
      toast.error('Please enter a valid 6-digit pincode')
      return
    }
    if (couponCode && (!couponResult?.valid)) {
      toast.error('Please apply a valid coupon or remove it')
      return
    }
    setPlacing(true)
    try {
      const builds = groups.map((g) => ({
        pharmacyId: g.pharmacyId,
        items: g.items.map((it) => ({
          medicineId: it.medicineId,
          medicineName: it.medicineName,
          quantity: it.quantity,
          price: it.price,
          mrp: it.mrp,
        })),
        fulfilmentType,
        deliveryAddress: fulfilmentType === 'DELIVERY' ? deliveryAddress.trim() : undefined,
        deliveryPincode: fulfilmentType === 'DELIVERY' ? deliveryPincode.trim() : undefined,
        paymentMethod,
        couponCode: couponResult?.valid ? couponCode : undefined,
        prescriptionId: prescriptionId || undefined,
      }))

      // Create orders in parallel — server validates & redeems coupons atomically
      await Promise.all(builds.map((b) => api.post('/orders/create', b)))
      toast.success(t('cart.orderPlaced'))
      clearCart()
      setView('orders')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setPlacing(false)
    }
  }

  if (cart.length === 0) {
    return (
      <div className="space-y-4 pb-4">
        <h1 className="text-xl md:text-2xl font-semibold">Checkout</h1>
        <EmptyState
          icon={CheckCircle2}
          title="Nothing to checkout"
          message="Your cart is empty. Add items to proceed."
          actionLabel={t('home.findMedicine')}
          onAction={() => setView('find-medicine')}
        />
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-4">
      <button
        onClick={() => setView('cart')}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
      >
        <ArrowLeft className="h-4 w-4" /> {t('common.back')}
      </button>
      <h1 className="text-xl md:text-2xl font-semibold">{t('cart.placeOrder')}</h1>

      <div className="grid lg:grid-cols-3 gap-4">
        {/* Form */}
        <div className="lg:col-span-2 space-y-4">
          {/* Fulfilment */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Truck className="h-4 w-4 text-primary" />
                {t('cart.fulfilment')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <RadioGroup
                value={fulfilmentType}
                onValueChange={(v) => setFulfilmentType(v as any)}
                className="grid grid-cols-2 gap-3"
              >
                <Label htmlFor="ft-delivery" className="flex items-start gap-3 rounded-md border border-border/60 p-3 cursor-pointer hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                  <RadioGroupItem id="ft-delivery" value="DELIVERY" className="mt-1" />
                  <div>
                    <div className="font-medium text-sm flex items-center gap-2">
                      <Truck className="h-4 w-4" /> {t('cart.fulfilment.DELIVERY')}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      Home delivery in ~60 min • +₹{DELIVERY_FEE} fee
                    </div>
                  </div>
                </Label>
                <Label htmlFor="ft-pickup" className="flex items-start gap-3 rounded-md border border-border/60 p-3 cursor-pointer hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                  <RadioGroupItem id="ft-pickup" value="PICKUP" className="mt-1" />
                  <div>
                    <div className="font-medium text-sm flex items-center gap-2">
                      <Store className="h-4 w-4" /> {t('cart.fulfilment.PICKUP')}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      Pick up from pharmacy • Free
                    </div>
                  </div>
                </Label>
              </RadioGroup>

              {fulfilmentType === 'DELIVERY' && (
                <div className="space-y-3 pt-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="address">{t('cart.address')} *</Label>
                    <Textarea
                      id="address"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="House no, street, area, landmark"
                      rows={3}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pincode">{t('cart.pincode')} *</Label>
                    <Input
                      id="pincode"
                      value={deliveryPincode}
                      onChange={(e) => setDeliveryPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="110001"
                      inputMode="numeric"
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Payment */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-primary" />
                {t('cart.paymentMethod')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <RadioGroup
                value={paymentMethod}
                onValueChange={(v) => setPaymentMethod(v as any)}
                className="grid grid-cols-2 sm:grid-cols-4 gap-2"
              >
                {(['UPI', 'CARD', 'NETBANKING', 'COD'] as const).map((m) => (
                  <Label key={m} htmlFor={`pm-${m}`} className="flex items-center gap-2 rounded-md border border-border/60 p-2.5 cursor-pointer hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/5 text-sm">
                    <RadioGroupItem id={`pm-${m}`} value={m} />
                    <span className="font-medium">{t(`cart.method.${m}`)}</span>
                  </Label>
                ))}
              </RadioGroup>
            </CardContent>
          </Card>

          {/* Prescription attach */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                Attach prescription (optional)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {prescriptions.length === 0 ? (
                <div className="rounded-md border border-dashed border-border/60 p-3 text-sm text-muted-foreground">
                  No prescriptions uploaded. <button onClick={() => setView('prescriptions')} className="text-primary hover:underline">Upload one</button> for Rx medicines.
                </div>
              ) : (
                <Select value={prescriptionId || undefined} onValueChange={setPrescriptionId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="No prescription attached" />
                  </SelectTrigger>
                  <SelectContent>
                    {prescriptions.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.doctorName || 'Doctor'} —{' '}
                        {p.issuedAt ? new Date(p.issuedAt).toLocaleDateString() : '—'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <p className="text-[11px] text-muted-foreground">
                Required for scheduled drugs (Rx). Pharmacist verifies before dispatch.
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Summary */}
        <div className="lg:col-span-1">
          <Card className="lg:sticky lg:top-4">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Order summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="text-xs text-muted-foreground">
                {groups.length} pharmacy order{groups.length > 1 ? 's' : ''} • {cart.length} item{cart.length > 1 ? 's' : ''}
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto text-sm pr-1">
                {cart.map((it, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span className="truncate">
                      <span className="font-medium">{it.medicineName}</span>{' '}
                      <span className="text-muted-foreground">×{it.quantity}</span>
                    </span>
                    <span className="shrink-0"><Currency amount={it.price * it.quantity} /></span>
                  </div>
                ))}
              </div>

              <Separator />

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

              {/* Coupon input */}
              <div className="space-y-1.5">
                <div className="flex gap-2">
                  <Input
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    placeholder={t('cart.coupon')}
                    className="font-mono uppercase text-sm"
                    aria-label={t('cart.coupon')}
                  />
                  {couponCode && (
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => { setCouponCode(''); setCouponResult(null) }}
                      aria-label="Clear coupon"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
                {validating && (
                  <div className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" /> Validating coupon…
                  </div>
                )}
                {!validating && couponCode && couponResult?.valid && (
                  <div className="text-[11px] text-emerald-700 inline-flex items-center gap-1">
                    <Tag className="h-3 w-3" /> {couponResult.coupon?.description} (−<Currency amount={discount} />)
                  </div>
                )}
                {!validating && couponCode && couponResult && !couponResult.valid && (
                  <div className="text-[11px] text-rose-700">
                    {couponResult.message || t('coupon.invalid')}
                  </div>
                )}
              </div>

              <div className="flex justify-between font-semibold text-base">
                <span>{t('cart.total')}</span>
                <span><Currency amount={total} /></span>
              </div>

              <Button className="w-full" size="lg" onClick={placeOrder} disabled={placing || (!!couponCode && !couponResult?.valid)}>
                {placing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {t('cart.placeOrder')}
              </Button>

              <div className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3 w-3 shrink-0 mt-0.5" />
                <span>Server-side pricing. Coupon validated & redeemed atomically on order placement.</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
