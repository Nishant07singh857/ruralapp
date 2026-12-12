'use client'

import { enqueueOrderDraft } from '@/lib/offline/outbox'
import * as React from 'react'
import { useAppStore, type CartItem } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api, paiseOf } from '@/lib/api-client'
import { formatINR, percentOfPaise, sumPaise } from '@/lib/money'
import { payOrderWithRazorpay } from '@/components/app/common/razorpay'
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

// All money is integer PAISE (API/DB unit). Fees: ₹30 delivery, ₹10 platform.
const DELIVERY_FEE_PAISE = 3000
const PLATFORM_FEE_PAISE = 1000
const GST_PERCENT = 5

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
  const [verifying, setVerifying] = React.useState(false)
  // Payment preflight (GET /payments/config): null = not known yet.
  // Online payment is only offered when the server confirms Razorpay is
  // configured; otherwise UPI/Card are disabled and COD is the default,
  // so we never create an order that cannot be paid online.
  const [razorpayConfigured, setRazorpayConfigured] = React.useState<boolean | null>(null)

  React.useEffect(() => {
    let cancelled = false
    api.get<{ razorpayConfigured: boolean; codAvailable: boolean }>('/payments/config')
      .then((cfg) => {
        if (cancelled) return
        setRazorpayConfigured(cfg.razorpayConfigured === true)
        if (cfg.razorpayConfigured !== true) setPaymentMethod('COD')
      })
      .catch(() => {
        // Config unknown -> fail closed for online payment, COD still works.
        if (cancelled) return
        setRazorpayConfigured(false)
        setPaymentMethod('COD')
      })
    return () => { cancelled = true }
  }, [])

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

  // Cart item price/mrp are paise (from the API). Integer paise math only;
  // the server recomputes the authoritative total on order creation.
  const subtotal = Number(sumPaise(cart.map((it) => paiseOf(it.price) * it.quantity)))
  const deliveryFee = fulfilmentType === 'DELIVERY' && cart.length > 0 ? DELIVERY_FEE_PAISE : 0
  const platformFee = cart.length > 0 ? PLATFORM_FEE_PAISE : 0
  const gst = Number(percentOfPaise(BigInt(subtotal), GST_PERCENT))
  const discount = couponResult?.valid ? paiseOf(couponResult.discountAmount) : 0
  const total = Math.max(0, subtotal + deliveryFee + platformFee + gst - discount)
  const hasRxItems = cart.some((it) => it.prescriptionRequired)
  const isOnlinePayment = paymentMethod !== 'COD'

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
        setCouponResult({ valid: false, discountAmount: 0, message: e?.message || t('pat.validationFailed') })
      } finally {
        setValidating(false)
      }
    }, 400)
    return () => clearTimeout(tm)
  }, [couponCode, subtotal, fulfilmentType, groups])

  const placeOrder = async () => {
    if (cart.length === 0) return
    if (fulfilmentType === 'DELIVERY' && !deliveryAddress.trim()) {
      toast.error(t('pat.enterAddress'))
      return
    }
    if (fulfilmentType === 'DELIVERY' && !/^\d{6}$/.test(deliveryPincode.trim())) {
      toast.error(t('pat.validPincode'))
      return
    }
    if (couponCode && (!couponResult?.valid)) {
      toast.error(t('pat.couponFix'))
      return
    }
    // Never create an online-payment order the gateway cannot take.
    if (isOnlinePayment && razorpayConfigured !== true) {
      toast.error(t('pay.notConfigured'))
      setPaymentMethod('COD')
      return
    }
    // Schedule H/H1 gate: a prescription must be attached; the pharmacist
    // approves it (order gateStatus PENDING) before dispatch.
    if (hasRxItems && !prescriptionId) {
      toast.error(t('gate.rxRequired'))
      return
    }
    setPlacing(true)
    let builds: any[] = []
    try {
      builds = groups.map((g) => ({
        pharmacyId: g.pharmacyId,
        items: g.items.map((it) => ({
          medicineId: it.medicineId,
          medicineName: it.medicineName,
          quantity: it.quantity,
          price: paiseOf(it.price),
          mrp: it.mrp != null ? paiseOf(it.mrp) : undefined,
        })),
        fulfilmentType,
        deliveryAddress: fulfilmentType === 'DELIVERY' ? deliveryAddress.trim() : undefined,
        deliveryPincode: fulfilmentType === 'DELIVERY' ? deliveryPincode.trim() : undefined,
        paymentMethod,
        couponCode: couponResult?.valid ? couponCode : undefined,
        prescriptionId: prescriptionId || undefined,
      }))

      // Create orders in parallel — server validates & redeems coupons atomically
      const created = await Promise.all(
        builds.map((b) => api.post<{ order: { id: string } }>('/orders/create', b)),
      )
      const orderIds = created.map((c) => c.order?.id).filter(Boolean) as string[]
      clearCart()

      if (!isOnlinePayment) {
        toast.success(t('cart.orderPlaced'))
        setView('orders')
        return
      }

      // Online payment via Razorpay, one checkout per pharmacy order.
      // Paid state comes only from the server webhook — we poll, never assume.
      for (const orderId of orderIds) {
        const outcome = await payOrderWithRazorpay(orderId, {
          description: 'Medicine order',
          onVerifying: () => setVerifying(true),
        })
        setVerifying(false)
        if (outcome.kind === 'paid') {
          toast.success(t('pay.verified'))
        } else if (outcome.kind === 'pending-verify') {
          toast.info(t('pay.pendingVerify'))
        } else if (outcome.kind === 'not-configured') {
          toast.error(t('pay.notConfigured'))
        } else if (outcome.kind === 'dismissed') {
          toast.info(t('pay.dismissed'))
        } else {
          toast.error(`${t('pay.failed')} (${outcome.message})`)
        }
      }
      setView('orders')
    } catch (e: any) {
      if (!isOnlinePayment && builds.length > 0 && (e?.code === 'NETWORK_ERROR' || (typeof navigator !== 'undefined' && !navigator.onLine))) {
        for (const b of builds) await enqueueOrderDraft(b)
        toast.info(t('offline.savedOffline'))
        setView('orders')
        return
      }
      toast.error(e.message)
    } finally {
      setVerifying(false)
      setPlacing(false)
    }
  }

  if (cart.length === 0) {
    return (
      <div className="space-y-4 pb-4">
        <h1 className="text-xl md:text-2xl font-semibold">{t('pat.checkout')}</h1>
        <EmptyState
          icon={CheckCircle2}
          title={t('pat.nothingCheckout')}
          message={t('pat.cartEmptyMsg')}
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
                      {t('pat.homeDeliveryFee')} • +{formatINR(DELIVERY_FEE_PAISE)} {t('pat.fee')}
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
                className="grid grid-cols-1 sm:grid-cols-3 gap-2"
              >
                {(['UPI', 'CARD', 'COD'] as const).map((m) => {
                  const onlineDisabled = m !== 'COD' && razorpayConfigured === false
                  return (
                    <Label
                      key={m}
                      htmlFor={`pm-${m}`}
                      className={`flex items-center gap-2 rounded-md border border-border/60 p-3 min-h-12 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5 ${onlineDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-accent'}`}
                    >
                      <RadioGroupItem id={`pm-${m}`} value={m} disabled={onlineDisabled} />
                      <span className="font-medium">{t(`cart.method.${m}`)}</span>
                    </Label>
                  )
                })}
              </RadioGroup>
              <p className="text-xs text-muted-foreground mt-2">
                {isOnlinePayment ? t('pay.online') : t('pay.codNote')}
              </p>
              {razorpayConfigured === false && (
                <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 text-amber-900 p-3 text-sm" role="alert">
                  {t('pay.notConfigured')}
                </div>
              )}
              {verifying && (
                <div className="mt-2 rounded-md border border-sky-200 bg-sky-50 text-sky-900 p-3 text-sm flex items-center gap-2" role="status">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  {t('pay.verifying')}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Prescription attach */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                {hasRxItems ? t('gate.title') : 'Attach prescription (optional)'}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {prescriptions.length === 0 ? (
                <div className="rounded-md border border-dashed border-border/60 p-3 text-sm text-muted-foreground">
                  {t('pat.noRxUploaded')} <button onClick={() => setView('prescriptions')} className="text-primary hover:underline">{t('pat.uploadOne')}</button> {t('pat.forRxMedicines')}
                </div>
              ) : (
                <Select value={prescriptionId || undefined} onValueChange={setPrescriptionId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t('pat.noRxAttached')} />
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
              {hasRxItems && (
                <div className="rounded-md border border-amber-200 bg-amber-50 text-amber-900 p-3 text-sm" role="alert">
                  {t('gate.checkoutWarn')}
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">{t('pat.rxRequiredNote')}</p>
            </CardContent>
          </Card>
        </div>

        {/* Summary */}
        <div className="lg:col-span-1">
          <Card className="lg:sticky lg:top-4">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{t('pat.orderSummary')}</CardTitle>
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
                      aria-label={t('pat.clearCoupon')}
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

              <Button className="w-full min-h-12 text-base" size="lg" onClick={placeOrder} disabled={placing || verifying || (!!couponCode && !couponResult?.valid)}>
                {placing || verifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {verifying ? t('pay.verifying') : t('cart.placeOrder')}
              </Button>

              <div className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3 w-3 shrink-0 mt-0.5" />
                <span>{t('pat.serverPricing')}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
