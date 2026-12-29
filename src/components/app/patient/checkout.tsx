'use client'

import { enqueueOrderDraft } from '@/lib/offline/outbox'
import { buildCheckoutPlan, couponTargetGroup, runCheckoutOrders } from '@/lib/checkout-plan'
import { useCheckoutFees } from '@/lib/checkout-fees-client'
import * as React from 'react'
import { useAppStore, type CartItem } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api, paiseOf } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { payOrderWithRazorpay } from '@/components/app/common/razorpay'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { SuccessTick } from '@/components/design/success-tick'
import { ArrowLeft, Truck, Store, CreditCard, Loader2, FileText, ShieldCheck, Tag, X, Banknote, Smartphone, Pill, MapPin } from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'

import { EmptyArt, ScreenHead, StepJourney, fmtDate, statusLabel, useInFlightGuard } from './kit'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { BackButton } from '@/components/design/back-button'

// All money is integer PAISE (API/DB unit). Fees come from the server
// config (GET /checkout/fees via useCheckoutFees), never hardcoded,
// so the displayed total matches the server order total.

function mintCheckoutNonce(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `ck-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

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
  const guard = useInFlightGuard()
  const setView = useAppStore((s) => s.setView)
  const cart = useAppStore((s) => s.cart)
  const clearCart = useAppStore((s) => s.clearCart)
  const viewParams = useAppStore((s) => s.viewParams)

  // Draft restore (long form): a refresh / accidental back must not
  // wipe address, fulfilment, payment choice or prescription pick.
  // sessionStorage only (address is PII; tab close clears it), and
  // the draft is cleared once the order is placed.
  const [draft] = React.useState(() => {
    try { return JSON.parse(sessionStorage.getItem('swasth-checkout-draft') || 'null') } catch { return null }
  })
  const [fulfilmentType, setFulfilmentType] = React.useState<'DELIVERY' | 'PICKUP'>(draft?.fulfilmentType === 'PICKUP' ? 'PICKUP' : 'DELIVERY')
  const [deliveryAddress, setDeliveryAddress] = React.useState(typeof draft?.deliveryAddress === 'string' ? draft.deliveryAddress : '')
  const [deliveryPincode, setDeliveryPincode] = React.useState(typeof draft?.deliveryPincode === 'string' ? draft.deliveryPincode : '')
  const [paymentMethod, setPaymentMethod] = React.useState<'UPI' | 'CARD' | 'NETBANKING' | 'COD'>(
    ['UPI', 'CARD', 'NETBANKING', 'COD'].includes(draft?.paymentMethod) ? draft.paymentMethod : 'UPI')
  const [prescriptionId, setPrescriptionId] = React.useState(typeof draft?.prescriptionId === 'string' ? draft.prescriptionId : '')
  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [couponCode, setCouponCode] = React.useState(viewParams.couponCode || (typeof draft?.couponCode === 'string' ? draft.couponCode : ''))
  React.useEffect(() => {
    try {
      sessionStorage.setItem('swasth-checkout-draft', JSON.stringify({
        fulfilmentType, deliveryAddress, deliveryPincode, paymentMethod, prescriptionId, couponCode,
      }))
    } catch { /* ignore */ }
  }, [fulfilmentType, deliveryAddress, deliveryPincode, paymentMethod, prescriptionId, couponCode])
  const [couponResult, setCouponResult] = React.useState<ValidateResult | null>(null)
  const [validating, setValidating] = React.useState(false)
  const couponSeqRef = React.useRef(0)
  const [placing, setPlacing] = React.useState(false)
  const [verifying, setVerifying] = React.useState(false)
  // Payment preflight (GET /payments/config): null = not known yet.
  // Online payment is only offered when the server confirms Razorpay is
  // configured; otherwise UPI/Card are disabled and COD is the default,
  // so we never create an order that cannot be paid online.
  const [razorpayConfigured, setRazorpayConfigured] = React.useState<boolean | null>(null)
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({})
  const [rxLoadError, setRxLoadError] = React.useState(false)
  const [contact, setContact] = React.useState<{ name: string; phone: string } | null>(null)
  const [unpaidOrderIds, setUnpaidOrderIds] = React.useState<string[]>([])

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

  const loadPrescriptions = React.useCallback(() => {
    setRxLoadError(false)
    api.get<{ items: Prescription[] }>('/prescriptions')
      .then((d) => setPrescriptions(d.items || []))
      .catch(() => setRxLoadError(true))
  }, [])
  React.useEffect(() => { loadPrescriptions() }, [loadPrescriptions])

  // Prefill saved address (profile first, then last-used on this device)
  // and show who the delivery will be handed to.
  React.useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('swasth-delivery') || 'null')
      if (saved?.address) setDeliveryAddress((v) => v || saved.address)
      if (saved?.pincode) setDeliveryPincode((v) => v || saved.pincode)
    } catch { /* ignore */ }
    api.get<{ user: { name: string; phone: string | null; patient: { address: string | null; pincode: string | null } | null } }>('/profile')
      .then((d) => {
        if (d.user?.patient?.address) setDeliveryAddress((v) => v || d.user.patient!.address!)
        if (d.user?.patient?.pincode) setDeliveryPincode((v) => v || d.user.patient!.pincode!)
        if (d.user) setContact({ name: d.user.name, phone: d.user.phone || '' })
      })
      .catch(() => undefined)
  }, [])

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

  // HIGH-20: one order per pharmacy, each with its own delivery/platform
  // fee + GST. Displayed totals are the SUM of per-pharmacy order totals
  // (buildCheckoutPlan mirrors orders/create), never one fee for N orders.
  // Coupon is allocated to ONE pharmacy order (largest subtotal) and
  // validated against that group's subtotal, so shown discount == server
  // discount and it redeems exactly once.
  const planGroups = React.useMemo(
    () =>
      groups.map((g) => ({
        pharmacyId: g.pharmacyId,
        pharmacyName: g.pharmacyName,
        items: g.items.map((it) => ({
          medicineId: it.medicineId,
          medicineName: it.medicineName,
          quantity: it.quantity,
          pricePaise: paiseOf(it.price),
        })),
      })),
    [groups],
  )
  const couponTarget = React.useMemo(() => couponTargetGroup(planGroups), [planGroups])
  const couponGroupSubtotal = couponTarget
    ? couponTarget.items.reduce((sum, it) => sum + it.pricePaise * it.quantity, 0)
    : 0
  const discount = couponResult?.valid ? paiseOf(couponResult.discountAmount) : 0
  // Stable per checkout session: retries/partial failures reuse the same
  // per-pharmacy idempotency keys; a fresh checkout mints a fresh nonce.
  const [checkoutNonce, setCheckoutNonce] = React.useState(mintCheckoutNonce)
  const fees = useCheckoutFees()
  const plan = React.useMemo(
    () =>
      buildCheckoutPlan(planGroups, {
        fulfilmentType,
        checkoutKey: checkoutNonce,
        couponDiscountPaise: discount,
        fees,
      }),
    [planGroups, fulfilmentType, discount, checkoutNonce, fees],
  )
  const subtotal = plan.medicineTotalPaise
  const deliveryFee = plan.deliveryFeePaise
  const platformFee = plan.platformFeePaise
  const gst = plan.gstPaise
  const total = plan.totalPaise
  const hasRxItems = cart.some((it) => it.prescriptionRequired)
  const isOnlinePayment = paymentMethod !== 'COD'

  // Validate coupon whenever code or cart changes (debounced)
  React.useEffect(() => {
    const code = couponCode.trim().toUpperCase()
    if (!code || couponGroupSubtotal <= 0) {
      setCouponResult(null)
      return
    }
    const seq = ++couponSeqRef.current
    const tm = setTimeout(async () => {
      setValidating(true)
      try {
        const res = await api.post<ValidateResult>('/coupons/validate', {
          code,
          cartTotal: couponGroupSubtotal,
          pharmacyId: couponTarget?.pharmacyId,
        })
        // A slower earlier validation must never bless a changed code.
        if (couponSeqRef.current === seq) setCouponResult(res)
      } catch (e) {
        if (couponSeqRef.current === seq) {
          setCouponResult({ valid: false, discountAmount: 0, message: friendlyError(e, t('pat.validationFailed')) })
        }
      } finally {
        if (couponSeqRef.current === seq) setValidating(false)
      }
    }, 400)
    return () => clearTimeout(tm)
  }, [couponCode, couponGroupSubtotal, fulfilmentType, couponTarget])

  const placeOrder = async () => {
    if (cart.length === 0) return
    const errors: Record<string, string> = {}
    if (fulfilmentType === 'DELIVERY' && !deliveryAddress.trim()) errors.address = t('pat.enterAddress')
    if (fulfilmentType === 'DELIVERY' && !/^[1-9]\d{5}$/.test(deliveryPincode.trim())) errors.pincode = t('pat.validPincode')
    if (couponCode && (!couponResult?.valid)) errors.coupon = t('pat.couponFix')
    if (hasRxItems && !prescriptionId) errors.rx = t('gate.rxRequired')
    setFieldErrors(errors)
    const first = ['address', 'pincode', 'rx', 'coupon'].find((k) => errors[k])
    if (first) {
      const el = document.getElementById(
        first === 'rx' ? 'checkout-rx-select' : first === 'coupon' ? 'checkout-coupon' : first,
      )
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (el instanceof HTMLElement && 'focus' in el) el.focus({ preventScroll: true })
      return
    }
    // Never create an online-payment order the gateway cannot take.
    if (isOnlinePayment && razorpayConfigured !== true) {
      setFieldErrors({ payment: t('pay.notConfigured') })
      setPaymentMethod('COD')
      return
    }
    if (!guard.tryStart('setPlacing')) return
    setPlacing(true)
    try {
      // HIGH-20: stable idempotency key per pharmacy order; coupon sent
      // ONLY to its allocated pharmacy; prices as pricePaise (paise, not
      // legacy rupees). Orders are created sequentially so a partial
      // failure leaves a known state and only the remaining pharmacies
      // are retried/enqueued — never duplicates of succeeded ones.
      const builds = groups.map((g) => {
        const orderPlan = plan.orders.find((o) => o.pharmacyId === g.pharmacyId)
        return {
          pharmacyId: g.pharmacyId,
          idempotencyKey: orderPlan?.idempotencyKey ?? `${checkoutNonce}:${g.pharmacyId}`,
          items: g.items.map((it) => ({
            medicineId: it.medicineId,
            medicineName: it.medicineName,
            quantity: it.quantity,
            pricePaise: paiseOf(it.price),
            mrpPaise: it.mrp != null ? paiseOf(it.mrp) : undefined,
          })),
          fulfilmentType,
          deliveryAddress: fulfilmentType === 'DELIVERY' ? deliveryAddress.trim() : undefined,
          deliveryPincode: fulfilmentType === 'DELIVERY' ? deliveryPincode.trim() : undefined,
          paymentMethod,
          couponCode:
            couponResult?.valid && g.pharmacyId === plan.couponPharmacyId ? couponCode : undefined,
          prescriptionId: prescriptionId || undefined,
        }
      })

      const run = await runCheckoutOrders(builds, {
        post: (b) => api.post<{ order: { id: string } }>('/orders/create', b),
        enqueue: (b) => enqueueOrderDraft(b as any),
        shouldEnqueue: (e: any) =>
          !isOnlinePayment &&
          (e?.code === 'NETWORK_ERROR' || (typeof navigator !== 'undefined' && !navigator.onLine)),
      })
      const orderIds = run.created.map((c) => c.orderId).filter(Boolean) as string[]

      if (run.error) {
        // Partial failure: succeeded pharmacies leave the cart; the rest
        // stay for a retry that reuses the same idempotency keys.
        const donePharmacies = new Set(run.created.map((c) => c.build.pharmacyId))
        if (donePharmacies.size > 0) {
          useAppStore.setState((st) => ({
            cart: st.cart.filter((it) => !donePharmacies.has(it.pharmacyId)),
          }))
        }
        if (run.enqueuedOffline) {
          // Remaining orders saved offline with their stable keys; they
          // sync (replay-safe) when internet returns.
          useAppStore.setState((st) => ({
            cart: st.cart.filter(
              (it) => !run.remaining.some((b) => b.pharmacyId === it.pharmacyId),
            ),
          }))
          toast.info(t('offline.savedOffline'))
          setView('orders')
          return
        }
        toast.error(friendlyError(run.error, t('pat.validationFailed')))
        return
      }
      if (fulfilmentType === 'DELIVERY') {
        try {
          localStorage.setItem('swasth-delivery', JSON.stringify({
            address: deliveryAddress.trim(), pincode: deliveryPincode.trim(),
          }))
        } catch { /* ignore */ }
        api.patch('/profile', {
          patient: { address: deliveryAddress.trim(), pincode: deliveryPincode.trim() },
        }).catch(() => undefined)
      }
      clearCart()
      try { sessionStorage.removeItem('swasth-checkout-draft') } catch { /* ignore */ }
      setCheckoutNonce(mintCheckoutNonce())

      if (!isOnlinePayment) {
        toast.success(t('cart.orderPlaced'), window.matchMedia('(min-width: 1024px)').matches ? { icon: <SuccessTick className="h-6 w-6 shrink-0" /> } : undefined)
        setView('orders')
        return
      }

      // Online payment via Razorpay, one checkout per pharmacy order.
      // Paid state comes only from the server webhook — we poll, never assume.
      const unpaid: string[] = []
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
          unpaid.push(orderId)
        } else if (outcome.kind === 'not-configured') {
          toast.error(t('pay.notConfigured'))
          unpaid.push(orderId)
        } else if (outcome.kind === 'dismissed') {
          toast.info(t('pay.dismissed'))
          unpaid.push(orderId)
        } else {
          toast.error(t('pay.failed'))
          unpaid.push(orderId)
        }
      }
      if (unpaid.length > 0) {
        // Order exists, payment does not: stay here with a clear recovery
        // path instead of silently landing on Orders.
        setUnpaidOrderIds(unpaid)
        return
      }
      setView('orders')
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setVerifying(false)
      guard.end('setPlacing'); setPlacing(false)
    }
  }

  if (cart.length === 0) {
    return (
      <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
        <ScreenHead eyebrow={t('pat2.checkout.eyebrow')} title={t('pat.checkout')} />
        {unpaidOrderIds.length > 0 && (
          <div className="space-y-3 rounded-card border border-sw-olive/60 bg-sw-mint p-5 text-base leading-relaxed text-sw-forest" role="alert">
            <p>{t('pat.unpaidOrders')}</p>
            <div className="flex flex-wrap gap-2">
              {unpaidOrderIds.map((oid) => (
                <ArrowButton key={oid} onClick={() => setView('order-detail', { id: oid })}>
                  {t('pay.payNow')}
                </ArrowButton>
              ))}
              <ArrowButton onClick={() => setView('orders')}>{t('pat2.orders.title')}</ArrowButton>
            </div>
          </div>
        )}
        <EmptyArt
          kind="box"
          title={t('pat.nothingCheckout')}
          sub={t('pat.cartEmptyMsg')}
          action={<ArrowButton onClick={() => setView('find-medicine')}>{t('home.findMedicine')}</ArrowButton>}
        />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-44 text-sw-ink sm:space-y-8 min-[600px]:pb-32 lg:pb-10">
      <BackButton onClick={() => setView('cart')}>{t('common.back')}</BackButton>
      <div>
        <Eyebrow>{t('pat2.checkout.eyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">{t('pat2.checkout.title')} <span className="text-sw-olive">{t('pat2.checkout.accent')}</span></h1>
        {/* 3-word progress: address, payment, confirm — all on this screen */}
        <div className="mt-5"><StepJourney steps={[t('pat2.checkout.stepAddress'), t('pat2.checkout.stepPayment'), t('pat2.checkout.stepConfirm')]} current={fulfilmentType === 'DELIVERY' && (!deliveryAddress.trim() || !/^[1-9]\d{5}$/.test(deliveryPincode.trim())) ? 0 : hasRxItems && !prescriptionId ? 1 : 2} /></div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-3">
        {/* Form */}
        <div className="space-y-5 lg:col-span-2">
          {/* Fulfilment */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
                <Truck className="h-5 w-5 text-sw-olive" aria-hidden />
                {t('cart.fulfilment')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <RadioGroup
                value={fulfilmentType}
                onValueChange={(v) => setFulfilmentType(v as any)}
                className="grid gap-3 sm:grid-cols-2"
              >
                <Label htmlFor="ft-delivery" className="flex min-h-[5.5rem] cursor-pointer items-start gap-3 rounded-card border border-sw-hairline p-5 transition-[color,background-color,border-color,transform] hover:bg-sw-sage has-[:checked]:border-sw-forest has-[:checked]:bg-sw-sage motion-safe:active:scale-[0.99]">
                  <RadioGroupItem id="ft-delivery" value="DELIVERY" className="mt-1" />
                  <div>
                    <div className="flex items-center gap-2 text-base font-semibold text-sw-ink">
                      <Truck className="h-6 w-6 text-sw-olive" aria-hidden /> {t('cart.fulfilment.DELIVERY')}
                    </div>
                    <div className="mt-1 text-sm text-sw-muted">
                      {t('pat.homeDeliveryFee')} • +{formatINR(fees.deliveryFeePaise)} {t('pat.fee')}
                    </div>
                  </div>
                </Label>
                <Label htmlFor="ft-pickup" className="flex min-h-[5.5rem] cursor-pointer items-start gap-3 rounded-card border border-sw-hairline p-5 transition-[color,background-color,border-color,transform] hover:bg-sw-sage has-[:checked]:border-sw-forest has-[:checked]:bg-sw-sage motion-safe:active:scale-[0.99]">
                  <RadioGroupItem id="ft-pickup" value="PICKUP" className="mt-1" />
                  <div>
                    <div className="flex items-center gap-2 text-base font-semibold text-sw-ink">
                      <Store className="h-6 w-6 text-sw-olive" aria-hidden /> {t('cart.fulfilment.PICKUP')}
                    </div>
                    <div className="mt-1 text-sm text-sw-muted">
                      {t('pat2.checkout.pickupNote')}
                    </div>
                  </div>
                </Label>
              </RadioGroup>

              {fulfilmentType === 'DELIVERY' && (
                <div className="space-y-4 rounded-card bg-sw-sage p-5">
                  <div className="space-y-2">
                    {/* scroll-mb-44! on this page's fields: focus scroll
                        clears the fixed CTA bar + bottom nav (! beats the
                        unlayered global input scroll-margin) */}
                    <Label htmlFor="address" className="flex items-center gap-2 text-base font-semibold text-sw-forest">
                      <MapPin className="h-5 w-5 text-sw-olive" aria-hidden />
                      {t('cart.address')} *
                    </Label>
                    <Textarea
                      id="address"
                      autoComplete="street-address"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder={t('pat2.checkout.addressPlaceholder')}
                      aria-invalid={fieldErrors.address ? true : undefined}
                      aria-describedby={`checkout-address-hint${fieldErrors.address ? ' checkout-address-error' : ''}`}
                      rows={3}
                      className="scroll-mb-44! min-h-28 rounded-card bg-sw-card text-base"
                    />
                    <p id="checkout-address-hint" className="text-sm text-sw-muted">{t('pat2.checkout.landmarkHint')}</p>
                    {fieldErrors.address && <p id="checkout-address-error" role="alert" className="text-base font-semibold text-destructive">{fieldErrors.address}</p>}
                    {contact && (
                      <p className="text-base text-sw-muted">
                        {t('pat.deliveryContact')}: <span className="font-semibold text-sw-ink">{contact.name}</span>
                        {contact.phone ? ` · ${contact.phone}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="pincode" className="text-base font-semibold text-sw-forest">{t('cart.pincode')} *</Label>
                    <Input
                      id="pincode"
                      value={deliveryPincode}
                      onChange={(e) => setDeliveryPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="110001"
                      className="scroll-mb-44! max-w-48 text-lg font-semibold tracking-widest"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      enterKeyHint="done"
                      aria-invalid={fieldErrors.pincode ? true : undefined}
                      aria-describedby={fieldErrors.pincode ? 'checkout-pincode-error' : undefined}
                    />
                    {fieldErrors.pincode && <p id="checkout-pincode-error" role="alert" className="text-base font-semibold text-destructive">{fieldErrors.pincode}</p>}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Payment */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
                <CreditCard className="h-5 w-5 text-sw-olive" aria-hidden />
                {t('cart.paymentMethod')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <RadioGroup
                value={paymentMethod}
                onValueChange={(v) => setPaymentMethod(v as any)}
                className="grid gap-3 sm:grid-cols-3"
              >
                {(['COD', 'UPI', 'CARD'] as const).map((m) => {
                  const onlineDisabled = m !== 'COD' && razorpayConfigured === false
                  return (
                    <Label
                      key={m}
                      htmlFor={`pm-${m}`}
                      className={`flex min-h-[5.5rem] flex-col items-start justify-center gap-2 rounded-card border border-sw-hairline p-5 text-base has-[:checked]:border-sw-forest has-[:checked]:bg-sw-sage ${onlineDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-sw-sage'}`}
                    >
                      <span className="flex items-center gap-2">
                        <RadioGroupItem id={`pm-${m}`} value={m} disabled={onlineDisabled} />
                        {m === 'COD' ? <Banknote className="h-6 w-6 text-sw-olive" aria-hidden /> : m === 'UPI' ? <Smartphone className="h-6 w-6 text-sw-olive" aria-hidden /> : <CreditCard className="h-6 w-6 text-sw-olive" aria-hidden />}
                      </span>
                      <span className="font-semibold text-sw-ink">{statusLabel(t, 'cart.method', m)}</span>
                    </Label>
                  )
                })}
              </RadioGroup>
              <p className="mt-3 text-base text-sw-muted">
                {isOnlinePayment ? t('pay.online') : t('pay.codNote')}
              </p>
              {razorpayConfigured === false && (
                <div className="mt-3 rounded-card bg-sw-mint p-5 text-base leading-relaxed text-sw-forest" role="alert">
                  {t('pay.notConfigured')}
                </div>
              )}
              {verifying && (
                <div className="mt-3 flex items-center gap-3 rounded-card bg-sw-mint p-5 text-base text-sw-forest" role="status">
                  <Loader2 className="h-6 w-6 shrink-0 animate-spin" aria-hidden />
                  {t('pay.verifying')}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Prescription attach */}
          <Card id="checkout-rx">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
                <FileText className="h-5 w-5 text-sw-olive" aria-hidden />
                {hasRxItems ? t('gate.title') : t('pat2.checkout.attachRxOptional')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {rxLoadError ? (
                <div className="space-y-3 rounded-card border border-destructive/40 bg-destructive/5 p-5 text-base leading-relaxed" role="alert">
                  <p>{t('pat.rxListFailed')}</p>
                  <ArrowButton onClick={loadPrescriptions}>{t('common.retry')}</ArrowButton>
                </div>
              ) : prescriptions.length === 0 ? (
                <div className="rounded-card border border-dashed border-sw-olive/60 bg-sw-sage p-5 text-base leading-relaxed text-sw-muted">
                  {t('pat.noRxUploaded')} <button type="button" onClick={() => setView('prescriptions')} className="inline-flex min-h-12 items-center rounded-full px-2 font-bold text-sw-forest underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">{t('pat.uploadOne')}</button> {t('pat.forRxMedicines')}
                </div>
              ) : (
                <Select value={prescriptionId || undefined} onValueChange={setPrescriptionId}>
                  <SelectTrigger
                    id="checkout-rx-select"
                    className="w-full rounded-full"
                    aria-label={hasRxItems ? t('gate.title') : t('pat2.checkout.attachRxOptional')}
                    aria-invalid={fieldErrors.rx ? true : undefined}
                    aria-describedby={`checkout-rx-note${fieldErrors.rx ? ' checkout-rx-error' : ''}`}
                  >
                    <SelectValue placeholder={t('pat.noRxAttached')} />
                  </SelectTrigger>
                  <SelectContent>
                    {prescriptions.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.doctorName || t('rx.doctor')} —{' '}
                        {p.issuedAt ? fmtDate(p.issuedAt) : '—'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {hasRxItems && (
                <div className="rounded-card bg-sw-mint p-5 text-base leading-relaxed text-sw-forest" role="alert">
                  {t('gate.checkoutWarn')}
                </div>
              )}
              {fieldErrors.rx && <p id="checkout-rx-error" role="alert" className="text-base font-semibold text-destructive">{fieldErrors.rx}</p>}
              <p id="checkout-rx-note" className="text-sm text-sw-muted">{t('pat.rxRequiredNote')}</p>
            </CardContent>
          </Card>
        </div>

        {/* Summary */}
        <div className="lg:col-span-1">
          <Card variant="mint" className="p-focal-mint border-0 shadow-none lg:sticky lg:top-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">{t('pat.orderSummary')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="text-sm text-sw-muted">
                {t.plural('pat2.checkout.pharmacyOrders', groups.length)} • {t.plural('pat2.orders.itemsCount', cart.length)}
              </div>
              {plan.orders.length > 1 && (
                <div className="space-y-1.5 rounded-card bg-sw-sage p-3 text-sm">
                  {plan.orders.map((o) => (
                    <div key={o.pharmacyId} className="flex justify-between gap-2">
                      <span className="min-w-0 break-words text-sw-muted">{o.pharmacyName || o.pharmacyId}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-sw-forest">
                        <Currency amount={o.totalPaise} />
                      </span>
                    </div>
                  ))}
                  <p className="text-sw-muted">{t('pat2.checkout.perPharmacyFees')}</p>
                </div>
              )}

              <div className="max-h-72 space-y-3 overflow-y-auto pe-1">
                {cart.map((it, idx) => (
                  <div key={idx} className="flex items-center gap-3">
                    {/* Gradient tile stands in for the medicine photo (no image field in cart data). */}
                    <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest"><Pill className="h-6 w-6" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-base font-semibold text-sw-ink">{it.medicineName}</span>
                      <span className="text-sm text-sw-muted">×{it.quantity}</span>
                    </span>
                    <span className="shrink-0 text-base font-semibold tabular-nums text-sw-forest"><Currency amount={it.price * it.quantity} /></span>
                  </div>
                ))}
              </div>

              <Separator />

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

              {/* Coupon input */}
              <div className="space-y-1.5">
                <div className="flex gap-2">
                  <Input
                    id="checkout-coupon"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    placeholder={t('cart.coupon')}
                    className="scroll-mb-44! min-h-12 font-mono uppercase"
                    aria-label={t('cart.coupon')}
                    aria-invalid={fieldErrors.coupon || (couponCode && couponResult && !couponResult.valid) ? true : undefined}
                    aria-describedby={fieldErrors.coupon ? 'checkout-coupon-error' : couponCode && couponResult && !couponResult.valid ? 'checkout-coupon-invalid' : undefined}
                  />
                  {couponCode && (
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => { setCouponCode(''); setCouponResult(null) }}
                      aria-label={t('pat.clearCoupon')}
                    >
                      <X className="h-5 w-5" />
                    </Button>
                  )}
                </div>
                {validating && (
                  <div className="inline-flex items-center gap-2 text-sm text-sw-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t('pat2.checkout.validatingCoupon')}
                  </div>
                )}
                {!validating && couponCode && couponResult?.valid && (
                  <div className="text-sm text-success inline-flex items-center gap-1">
                    <Tag className="h-4 w-4" aria-hidden /> {couponResult.coupon?.description} (−<Currency amount={discount} />)
                  </div>
                )}
                {!validating && couponCode && couponResult && !couponResult.valid && (
                  <div id="checkout-coupon-invalid" className="text-sm text-destructive" role="alert">
                    {t('coupon.invalid')}
                  </div>
                )}
                {fieldErrors.coupon && (
                  <p id="checkout-coupon-error" role="alert" className="text-base font-semibold text-destructive">{fieldErrors.coupon}</p>
                )}
              </div>

              <div className="flex items-end justify-between gap-3 border-t border-sw-hairline pt-4">
                <span className="text-base font-medium text-sw-forest">{t('cart.total')}</span>
                <span className="text-3xl font-semibold tabular-nums tracking-tight text-sw-forest"><Currency amount={total} /></span>
              </div>

              <ArrowButton className="hidden w-full justify-between lg:inline-flex" onClick={placeOrder} aria-busy={placing || verifying || undefined} disabled={placing || verifying || (!!couponCode && !couponResult?.valid)}>
                <span className="inline-flex items-center gap-2">
                  {(placing || verifying) && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                  {verifying ? t('pay.verifying') : t('cart.placeOrder')}
                </span>
                <span className="tabular-nums"><Currency amount={total} /></span>
              </ArrowButton>

              <div className="flex items-start gap-2 text-sm text-sw-muted">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
                <span>{t('pat.serverPricing')}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Scroll-clear spacer: last content clears the fixed CTA + nav */}
      <div aria-hidden className="h-24 lg:hidden" />
      {/* Sticky CTA (phone/tablet) — same handler/disabled logic as summary CTA */}
      <div className="fixed inset-x-3 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-40 min-[600px]:bottom-3 rounded-sheet border border-sw-hairline bg-sw-card/90 p-2 shadow-[0_18px_40px_-18px_rgb(11_61_42/0.4)] backdrop-blur-xl lg:hidden">
        <ArrowButton className="w-full justify-between" onClick={placeOrder} aria-busy={placing || verifying || undefined} disabled={placing || verifying || (!!couponCode && !couponResult?.valid)}>
          <span className="inline-flex items-center gap-2">
            {(placing || verifying) && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
            {verifying ? t('pay.verifying') : t('cart.placeOrder')}
          </span>
          <span className="tabular-nums"><Currency amount={total} /></span>
        </ArrowButton>
      </div>
    </div>
  )
}
