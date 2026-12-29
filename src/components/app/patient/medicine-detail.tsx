'use client'

import dynamic from 'next/dynamic'

const SubstitutesPanel = dynamic(() => import('./substitutes-panel').then(m => m.SubstitutesPanel), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import { FrostedCard } from '@/components/design/frosted-card'
import { ErrorState as DesignErrorState, LoadingState as DesignLoadingState } from '@/components/design/states'
import {
  ArrowLeft,
  MapPin,
  Clock,
  Megaphone,
  FileText,
  AlertTriangle,
  Package,
} from 'lucide-react'
import {
  AvailabilityPill,
  Currency,
  Freshness,
} from '@/components/app/common/states'
import { MedicineImage } from '@/components/app/common/medicine-image'
import { toast } from 'sonner'
import { AvatarDisc, EmptyArt, fmtDate, safeNumber, SortSelect, ShowMore, tOr, useVisibleCount } from './kit'
import {
  CHECKOUT_DELIVERY_FEE_PAISE,
  CHECKOUT_PLATFORM_FEE_PAISE,
  CHECKOUT_GST_PERCENT,
} from '@/lib/checkout-plan'
import { formatINR } from '@/lib/money'
import { friendlyError } from '@/lib/friendly-error'
import { BackButton } from '@/components/design/back-button'

interface Medicine {
  id: string
  name: string
  genericName: string | null
  composition: string | null
  manufacturer: string | null
  strength: string | null
  form: string | null
  packSize: string | null
  category: string | null
  prescriptionRequired: boolean
  schedule: string | null
  hsnCode: string | null
  mrp: number | null
  description: string | null
  imageUrl: string | null
}

interface PharmacyAvail {
  pharmacyId: string
  pharmacyName: string
  pharmacyRating: number
  pharmacyAddress: string
  city: string | null
  distanceKm: number | null
  etaMinutes: number | null
  quantity: number
  mrp: number
  sellingPrice: number
  availabilityStatus: string
  expiryDate: string | null
  batchNumber: string | null
  updatedAt: string
}

export function MedicineDetail() {
  const t = useT()
  const id = useAppStore((s) => s.viewParams.id)
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)
  const cart = useAppStore((s) => s.cart)

  const [medicine, setMedicine] = React.useState<Medicine | null>(null)
  const [availability, setAvailability] = React.useState<PharmacyAvail[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [sort, setSort] = React.useState('best')
  const visible = useVisibleCount(9, `${id}|${sort}`)
  const loadSeqRef = React.useRef(0)

  const load = React.useCallback(async () => {
    if (!id) return
    const seq = ++loadSeqRef.current
    setLoading(true)
    setError(null)
    try {
      // Medicine first, location second: never block the screen on GPS.
      const data = await api.get<{ medicine: Medicine; availability: PharmacyAvail[] }>(`/medicines/${id}`)
      if (loadSeqRef.current !== seq) return
      setMedicine(data.medicine)
      setAvailability(Array.isArray(data.availability) ? data.availability : [])
      setLoading(false)
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            try {
              const near = await api.get<{ availability: PharmacyAvail[] }>(
                `/medicines/${id}?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`,
              )
              if (loadSeqRef.current === seq && Array.isArray(near.availability)) setAvailability(near.availability)
            } catch { /* distance is best-effort */ }
          },
          () => undefined,
          { timeout: 5000, maximumAge: 600000 },
        )
      }
    } catch (e) {
      if (loadSeqRef.current === seq) setError(friendlyError(e))
    } finally {
      if (loadSeqRef.current === seq) setLoading(false)
    }
  }, [id])

  React.useEffect(() => {
    load()
  }, [load])

  if (!id) {
    return (
      <EmptyArt kind="pill"
       
        title={t('pat.medicineNotSelected')}
        sub={t('pat.pickMedicineMsg')}
        action={<ArrowButton onClick={() => setView('find-medicine')}>{t('nav.findMedicine')}</ArrowButton>}
      />
    )
  }

  if (loading) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
      />
    )
  }
  if (!medicine) {
    return (
      <EmptyArt kind="pill"
       
        title={t('pat.medicineNotFound')}
        action={<BackButton onClick={() => setView('find-medicine')}>{t('common.back')}</BackButton>}
      />
    )
  }

  const handleAdd = (p: PharmacyAvail) => {
    addToCart({
      pharmacyId: p.pharmacyId,
      pharmacyName: p.pharmacyName,
      medicineId: medicine.id,
      medicineName: medicine.name,
      quantity: 1,
      price: p.sellingPrice,
      mrp: p.mrp,
      prescriptionRequired: medicine.prescriptionRequired,
    })
    toast.success(t('pat.addedToCartName', { name: medicine.name }), {
      action: { label: t('pat.viewCart'), onClick: () => setView('cart') },
    })
  }
  const cartQty = (pharmacyId: string) =>
    cart.filter((c) => c.pharmacyId === pharmacyId && c.medicineId === medicine.id)
      .reduce((n, c) => n + c.quantity, 0)

  // Presentation derivations only: cheapest in-stock offer for the sticky
  // CTA, and price-per-tablet when the pack size states a tablet/capsule
  // count. No new data is fetched and nothing is claimed without data.
  // Best value, not just cheapest: price + travel cost, expired stock out.
  const cheapest = [...availability]
    .filter((p) => p.availabilityStatus !== 'OUT_OF_STOCK')
    .filter((p) => !p.expiryDate || new Date(p.expiryDate).getTime() > Date.now())
    .sort((a, b) =>
      (safeNumber(a.sellingPrice, Number.MAX_SAFE_INTEGER) + safeNumber(a.distanceKm, 25) * 500) -
      (safeNumber(b.sellingPrice, Number.MAX_SAFE_INTEGER) + safeNumber(b.distanceKm, 25) * 500))[0]
  const packCount = (() => {
    if (!medicine.packSize) return null
    const labelled = medicine.packSize.match(/(\d+)\s*(?:tablets?|capsules?|tabs?|caps?)\b/i)
    if (labelled) return Number(labelled[1])
    if (medicine.form && /tablet|capsule/i.test(medicine.form)) {
      const bare = medicine.packSize.match(/(\d+)/)
      if (bare) return Number(bare[1])
    }
    return null
  })()
  const perTabletPaise =
    packCount && packCount > 0 && (cheapest?.sellingPrice ?? medicine.mrp) != null
      ? Math.round((cheapest?.sellingPrice ?? medicine.mrp ?? 0) / packCount)
      : null

  // Anti drip-pricing: the real per-pharmacy-order fees (same constants
  // the cart/checkout plan charges) are stated on this first price
  // screen, not discovered at checkout. Pickup drops the delivery fee.
  const feeNoteKey = 'pat2.detail.feeNote'
  const feeNoteVars = {
    delivery: formatINR(CHECKOUT_DELIVERY_FEE_PAISE),
    platform: formatINR(CHECKOUT_PLATFORM_FEE_PAISE),
    gst: CHECKOUT_GST_PERCENT,
  }
  const feeNoteTranslated = t(feeNoteKey, feeNoteVars)
  const feeNote =
    feeNoteTranslated === feeNoteKey
      ? `${t('cart.delivery')} ${feeNoteVars.delivery} + ${t('cart.platform')} ${feeNoteVars.platform} + ${t('cart.tax')} per pharmacy order — added at checkout, not included in this price.`
      : feeNoteTranslated

  return (
    <div className="space-y-6 pb-4 text-sw-ink sm:space-y-8">
      <BackButton onClick={() => setView('find-medicine')}>{t('common.back')}</BackButton>

      {/* Clinical header: photo, purpose, strength chips, price */}
      <section className="p-focal-mint p-rise p-5 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <MedicineImage name={medicine.name} imageUrl={medicine.imageUrl} size="lg" />
          <div className="min-w-0 flex-1">
            <Eyebrow>{medicine.category || t('pat2.detail.eyebrow')}</Eyebrow>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h1 className="text-[2rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.375rem]">
                {medicine.name}
              </h1>
              {medicine.prescriptionRequired ? (
                <Sticker tone="sage">{t('pat2.common.rx')}</Sticker>
              ) : (
                // OTC is information, not the primary action — neutral
                // outline; lime stays reserved for the primary CTA.
                <Sticker tone="white" className="bg-sw-mint">{t('med.otc')}</Sticker>
              )}
            </div>
            {medicine.genericName && (
              <p className="mt-2 text-lg leading-relaxed text-sw-muted">{medicine.genericName}</p>
            )}
            {medicine.description && (
              <p className="mt-3 max-w-2xl text-lg leading-relaxed text-sw-ink">{medicine.description}</p>
            )}
            {(medicine.strength || medicine.form || medicine.packSize) && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {[medicine.strength, medicine.form, medicine.packSize].filter(Boolean).map((chip) => (
                  <Sticker key={chip as string} tone="white">{chip}</Sticker>
                ))}
              </div>
            )}
            {medicine.manufacturer && (
              <p className="mt-3 text-base text-sw-muted">{medicine.manufacturer}</p>
            )}
          </div>
          <div className="p-glass-light shrink-0 p-5 lg:min-w-52">
            <p className="sw-eyebrow text-sw-forest">{t('pat2.common.mrp')}</p>
            <p className="mt-1 text-3xl font-semibold text-sw-forest"><Currency amount={medicine.mrp} /></p>
            {perTabletPaise != null && (
              <p className="mt-1.5 text-base text-sw-muted">
                {t('pat2.detail.perTablet')}{' '}
                <span className="font-semibold text-sw-forest"><Currency amount={perTabletPaise} /></span>
              </p>
            )}
            {medicine.packSize && (
              <p className="mt-1 text-base text-sw-muted">{medicine.packSize}</p>
            )}
            <p className="mt-3 border-t border-sw-hairline pt-3 text-sm leading-relaxed text-sw-muted">
              {feeNote}
            </p>
          </div>
        </div>

        {/* Rx gate, prominent */}
        {medicine.prescriptionRequired && (
          <div className="mt-6 flex flex-col gap-4 p-focal-mint p-5 sm:flex-row sm:items-center">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-olive">
              <AlertTriangle className="h-7 w-7" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold text-sw-forest">
                {t('med.prescriptionRequired')}
                {medicine.schedule && /H1?|X/i.test(medicine.schedule)
                  ? ` (${t('pat2.detail.schedule', { schedule: medicine.schedule })})`
                  : ''}
              </p>
              <p className="mt-1 text-base leading-relaxed text-sw-muted">{t('gate.cartWarn')}</p>
            </div>
            <ArrowButton variant="outline" className="shrink-0" onClick={() => setView('prescriptions')}>
              <FileText className="h-5 w-5" aria-hidden />
              {t('rx.upload')}
            </ArrowButton>
          </div>
        )}

        {(medicine.composition || medicine.schedule) && (
          <div className="mt-6 grid gap-3 border-t border-sw-hairline pt-6 sm:grid-cols-2 lg:grid-cols-3">
            {medicine.composition && (
              <div className="rounded-card bg-sw-sage p-4 sm:col-span-2 lg:col-span-1">
                <p className="sw-eyebrow text-sw-forest">{t('pat2.detail.composition')}</p>
                <p className="mt-1 text-lg font-medium leading-relaxed text-sw-forest">{medicine.composition}</p>
              </div>
            )}
            {medicine.schedule && (
              <div className="rounded-card bg-sw-sage p-4">
                <p className="sw-eyebrow text-sw-forest">{t('pat.schedule')}</p>
                <p className="mt-1 text-lg font-medium text-sw-forest">{medicine.schedule}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Availability */}
      <section>
        <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-sw-forest">
          <Package className="h-7 w-7 text-sw-olive" aria-hidden />
          {t('pat.availabilityAt')}
        </h2>
        {availability.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-base text-sw-muted" role="status">{tOr(t, 'pat2.detail.availabilityCount', `${availability.length} pharmacies`, { count: availability.length })}</p>
            <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
              options={[
                { value: 'best', label: tOr(t, 'pat2.detail.sortBest', 'Best value') },
                { value: 'price', label: tOr(t, 'pat2.find.sortPrice', 'Lowest price') },
                { value: 'distance', label: t('pat.sortNearest') },
              ]} />
          </div>
        ) : null}
        <div className="mt-4">
          {availability.length === 0 ? (
            <EmptyArt
              kind="pill"
              title={t('pat.noLiveAvailability')}
              sub={t('pat2.detail.noStockMsg')}
              action={
                <ArrowButton onClick={() => setView('request-create', { medicineName: medicine.name })}>
                  {t('med.broadcast')}
                </ArrowButton>
              }
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[...availability].sort((a, b) => sort === 'price'
                ? safeNumber(a.sellingPrice, Number.MAX_SAFE_INTEGER) - safeNumber(b.sellingPrice, Number.MAX_SAFE_INTEGER)
                : sort === 'distance'
                  ? safeNumber(a.distanceKm, Number.MAX_SAFE_INTEGER) - safeNumber(b.distanceKm, Number.MAX_SAFE_INTEGER)
                  : (safeNumber(a.sellingPrice, Number.MAX_SAFE_INTEGER) + safeNumber(a.distanceKm, 25) * 500) - (safeNumber(b.sellingPrice, Number.MAX_SAFE_INTEGER) + safeNumber(b.distanceKm, 25) * 500))
                .slice(0, visible.count).map((p) => (
                <article
                  key={p.pharmacyId}
                  className="p-card p-rise flex flex-col p-5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-2.5 break-words text-lg font-semibold text-sw-forest"><AvatarDisc name={p.pharmacyName} size="size-10" className="text-sm" /><span className="break-words">{p.pharmacyName}</span></h3>
                      <p className="mt-0.5 flex items-center gap-1.5 text-base text-sw-muted">
                        <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                        <span className="break-words">{p.pharmacyAddress}{p.city ? `, ${p.city}` : ''}</span>
                      </p>
                    </div>
                    <AvailabilityPill status={p.availabilityStatus} t={t} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-base text-sw-muted">
                    <span>{p.distanceKm != null && Number.isFinite(p.distanceKm) ? t('pat2.common.km', { distance: safeNumber(p.distanceKm).toFixed(1) }) : '—'}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-4 w-4" aria-hidden />
                      {p.etaMinutes != null ? t('pat2.common.min', { minutes: p.etaMinutes }) : '—'}
                    </span>
                    <span>{t('pat2.common.qty', { count: p.quantity })}</span>
                    <Freshness updatedAt={p.updatedAt} />
                  </div>
                  {(p.batchNumber || p.expiryDate) && (
                    <p className="mt-2 flex flex-wrap gap-x-3 text-sm text-sw-muted">
                      {p.batchNumber && <span>{t('pat2.common.batch', { batch: p.batchNumber })}</span>}
                      {p.expiryDate && (
                        <span>{t('pat2.common.expiry', { date: fmtDate(p.expiryDate) })}</span>
                      )}
                    </p>
                  )}
                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-sw-hairline pt-4">
                    <span className="text-2xl font-semibold text-sw-forest"><Currency amount={p.sellingPrice} /></span>
                    <ArrowButton
                      size="sm"
                      disabled={p.availabilityStatus === 'OUT_OF_STOCK' || (!!p.expiryDate && new Date(p.expiryDate).getTime() <= Date.now())}
                      onClick={() => handleAdd(p)}
                    >
                      {cartQty(p.pharmacyId) > 0 ? t('pat.inCart', { count: cartQty(p.pharmacyId) }) : t('med.add')}
                    </ArrowButton>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      <ShowMore shown={Math.min(visible.count, availability.length)} total={availability.length}
        onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, availability.length)} of ${availability.length}`, { shown: Math.min(visible.count, availability.length), total: availability.length })} />

      {/* Generic substitutes (saving card, pharmacist-confirmed) */}
      {medicine?.id ? <SubstitutesPanel medicineId={medicine.id} /> : null}

      {/* Broadcast CTA */}
      <section className="p-focal flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center sm:p-8">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-sw-cream">
            <Megaphone className="h-6 w-6 text-sw-lime" aria-hidden />
            {t('med.broadcast')}
          </h2>
          <p className="mt-1 max-w-xl text-base leading-relaxed text-sw-cream/85">
            {t('pat2.detail.broadcastMsg')}
          </p>
        </div>
        <ArrowButton
          variant="lime"
          className="shrink-0"
          onClick={() => setView('request-create', { medicineName: medicine.name })}
        >
          {t('pat.broadcastRequest')}
        </ArrowButton>
      </section>

      {/* Sticky primary CTA with amount */}
      <div className="sticky bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-20 ms-14 min-[600px]:ms-0 min-[600px]:bottom-6">
        <FrostedCard padding="sm" className="flex flex-wrap items-center justify-between gap-3 rounded-full py-2 pe-2 ps-6">
          {cheapest ? (
            <>
              <p className="min-w-0 text-base text-sw-muted">
                <span className="block break-words font-semibold text-sw-forest">{cheapest.pharmacyName}</span>
                <span className="text-xl font-semibold text-sw-forest"><Currency amount={cheapest.sellingPrice} /></span>
                {cheapest.distanceKm != null ? <span> · {t('pat2.common.km', { distance: cheapest.distanceKm })}</span> : null}
                {cheapest.etaMinutes != null ? <span> · {t('pat2.common.min', { minutes: cheapest.etaMinutes })}</span> : null}
                {cheapest.expiryDate ? <span> · {t('pat2.common.expiry', { date: fmtDate(cheapest.expiryDate) })}</span> : null}
              </p>
              <ArrowButton className="shrink-0" onClick={() => handleAdd(cheapest)}>
                {cartQty(cheapest.pharmacyId) > 0 ? t('pat.inCart', { count: cartQty(cheapest.pharmacyId) }) : t('med.add')}
              </ArrowButton>
            </>
          ) : (
            <>
              <p className="min-w-0 text-base font-semibold text-sw-forest">{t('pat.noLiveAvailability')}</p>
              <ArrowButton
                className="shrink-0"
                onClick={() => setView('request-create', { medicineName: medicine.name })}
              >
                {t('pat.broadcastRequest')}
              </ArrowButton>
            </>
          )}
        </FrostedCard>
      </div>
    </div>
  )
}
