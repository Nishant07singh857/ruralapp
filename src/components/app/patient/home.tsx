'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useMedicines, useOrders, usePharmacies, usePrescriptions } from '@/lib/query/hooks'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Search, Pill, FileText, Stethoscope, Store, ShoppingBag,
  MapPin, Clock, Star, ArrowRight, ArrowUpRight, Mic, FlaskConical,
} from 'lucide-react'
import {
  StatusBadge, Currency,
} from '@/components/app/common/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { LoadingState as DesignLoadingState, ErrorState as DesignErrorState } from '@/components/design/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import { VOICE_AUTOSTART_KEY } from '@/lib/voice/pending'

interface Order { id: string; orderCode: string; status: string; totalAmount: number; items: { medicineName: string; quantity: number }[]; pharmacy: { name: string }; delivery?: { status: string; etaMinutes: number | null } | null }
interface Pharmacy { id: string; name: string; address: string; city: string | null; distanceKm: number | null; rating: number; operatingHours: string | null; verificationStatus: string }
interface Prescription { id: string; status: string; doctorName: string | null; issuedAt: string | null; items: { medicineName: string; quantity: number | null }[] }
interface Medicine { id: string; name: string; genericName: string | null; category: string | null; prescriptionRequired: boolean; mrp: number | null }

const cardClass = 'rounded-[20px] border border-sw-hairline bg-sw-card p-5 sm:p-6'
const rowClass =
  'w-full rounded-[1.25rem] border border-sw-hairline bg-sw-card p-4 text-start transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]'

function SectionHead({
  title,
  caption,
  onViewAll,
  viewAllLabel,
}: {
  title: string
  caption: string
  onViewAll: () => void
  viewAllLabel: string
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold tracking-tight text-sw-forest">{title}</h2>
        <p className="mt-1 text-base text-sw-muted">{caption}</p>
      </div>
      <button
        type="button"
        onClick={onViewAll}
        className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-semibold text-sw-forest transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]"
      >
        {viewAllLabel}
        <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
      </button>
    </div>
  )
}

function CardEmpty({
  icon: Icon,
  title,
  message,
  actionLabel,
  onAction,
}: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  title: string
  message?: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[1.25rem] bg-sw-sage px-5 py-8 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-sw-card text-sw-forest">
        <Icon className="h-7 w-7" aria-hidden />
      </span>
      <p className="text-lg font-semibold text-sw-forest">{title}</p>
      {message ? <p className="max-w-sm text-base leading-relaxed text-sw-muted">{message}</p> : null}
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-2 inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-forest py-1.5 pe-1.5 ps-5 text-base font-semibold text-sw-cream transition-[color,background-color,border-color,transform] hover:bg-sw-forest-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]"
        >
          {actionLabel}
          <span className="flex size-10 items-center justify-center rounded-full bg-sw-lime text-sw-forest" aria-hidden>
            <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
          </span>
        </button>
      ) : null}
    </div>
  )
}

export function PatientHome() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const ordersQuery = useOrders<{ items: Order[] }>()
  const prescriptionsQuery = usePrescriptions<{ items: Prescription[] }>()
  const pharmaciesQuery = usePharmacies<{ items: Pharmacy[] }>({ verifiedOnly: true })
  const medicinesQuery = useMedicines<{ items: Medicine[] }>({ limit: 8 })
  const loading = ordersQuery.isLoading || prescriptionsQuery.isLoading || pharmaciesQuery.isLoading || medicinesQuery.isLoading
  const orders = (ordersQuery.data?.items || []).filter((x) => x.status !== 'DELIVERED' && x.status !== 'CANCELLED' && x.status !== 'REJECTED').slice(0, 3)
  const prescriptions = (prescriptionsQuery.data?.items || []).slice(0, 2)
  const pharmacies = (pharmaciesQuery.data?.items || []).slice(0, 3)
  const medicines = (medicinesQuery.data?.items || []).slice(0, 6)

  if (loading) return <DesignLoadingState label={t('common.loading')} rows={4} />
  const hasError = ordersQuery.isError || prescriptionsQuery.isError || pharmaciesQuery.isError || medicinesQuery.isError
  const retryAll = () => { ordersQuery.refetch(); prescriptionsQuery.refetch(); pharmaciesQuery.refetch(); medicinesQuery.refetch() }

  const activeOrders = orders.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status))

  // Search + voice are the two equal hero paths above; tiles carry the rest.
  const serviceTiles = [
    { icon: FlaskConical, title: t('home.bookLab'), desc: t('lab.homeCollection'), view: 'labs' as const },
    { icon: Stethoscope, title: t('home.consultDoctor'), desc: t('pat2.home.doctorDesc'), view: 'doctors' as const },
    { icon: Store, title: t('home.findPharmacy'), desc: t('pat.home.pharmacyDesc'), view: 'pharmacies' as const },
    { icon: ShoppingBag, title: t('home.myOrders'), desc: t('pat.home.ordersDesc'), view: 'orders' as const },
  ]

  return (
    <div className="space-y-6 pb-4 text-sw-ink sm:space-y-10">
      {/* Greeting hero on mint: pill search and voice as equal paths */}
      <section className="rounded-[1.75rem] bg-sw-mint p-5 sm:rounded-[20px] sm:p-8">
        <div className="flex items-start gap-3.5 sm:gap-4">
          <Avatar className="size-12 shrink-0 sm:size-14">
            <AvatarFallback className="bg-sw-forest text-lg font-semibold text-sw-lime">
              {session?.name?.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase() || 'P'}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <Eyebrow tone="muted">{t('home.welcome')}</Eyebrow>
            <h1 className="sw-home-title mt-1.5 text-[1.85rem] font-semibold leading-[1.12] tracking-[-0.02em] text-sw-forest sm:mt-2 sm:text-[2.375rem] sm:font-medium sm:leading-[1.15]">
              <span className="sm:hidden">{session?.name?.split(' ')[0]}</span>
              <span className="hidden sm:inline">{session?.name}</span>{' '}
              <span className="block text-[1.5rem] leading-[1.18] text-sw-olive sm:inline sm:text-inherit sm:leading-inherit">{t('pat2.home.accent')}</span>
            </h1>
            <p className="mt-2.5 line-clamp-2 max-w-2xl text-base leading-relaxed text-sw-muted sm:mt-3 sm:line-clamp-none sm:text-lg">{t('pat.homeTagline')}</p>
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:mt-7 lg:grid-cols-2">
          <button
            type="button"
            onClick={() => setView('find-medicine')}
            aria-label={t('home.findMedicine')}
            className="flex min-h-16 w-full items-center gap-3 rounded-full border border-sw-hairline bg-sw-card py-2 pe-2 ps-5 text-start transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]"
          >
            <Search className="h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-lg font-semibold text-sw-forest">{t('home.findMedicine')}</span>
              <span className="block truncate text-base text-sw-muted">{t('pat2.home.searchDesc')}</span>
            </span>
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest" aria-hidden>
              <ArrowUpRight className="h-6 w-6 rtl:-scale-x-100" />
            </span>
          </button>

          {/* Voice hero: app khole, bas click, bole "hamko ye chiz chahiye" */}
          <button
            type="button"
            onClick={() => {
              try { sessionStorage.setItem(VOICE_AUTOSTART_KEY, '1') } catch { /* ignore */ }
              setView('voice-order')
            }}
            aria-label={t('voice.hero.button')}
            className="flex min-h-16 w-full items-center gap-3 rounded-full bg-sw-forest py-2 pe-2 ps-5 text-start text-sw-cream transition-[color,background-color,border-color,transform] hover:bg-sw-forest-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.99]"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-lg font-semibold">{t('voice.hero.button')}</span>
              <span className="block truncate text-base text-sw-cream/80">{t('voice.hero.sub')}</span>
            </span>
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest" aria-hidden>
              <Mic className="h-6 w-6" />
            </span>
          </button>
        </div>

        {/* Category chips (showcase home) — each opens a real search */}
        <div className="sw-phone-rail -mx-5 mt-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:px-0">
          {[
            { label: t('pat3.home.chipAll'), query: '' },
            { label: t('pat3.home.chipFever'), query: 'paracetamol' },
            { label: t('pat3.home.chipBpSugar'), query: 'metformin' },
            { label: t('pat3.home.chipMotherChild'), query: 'iron' },
            { label: t('pat3.home.chipElder'), query: 'calcium' },
          ].map((chip, i) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => setView('find-medicine', chip.query ? { query: chip.query } : undefined)}
              className={
                i === 0
                  ? 'inline-flex min-h-12 shrink-0 items-center rounded-full bg-sw-forest px-5 text-base font-semibold text-sw-cream transition-[background-color,transform] duration-200 ease-out hover:bg-sw-forest-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.98]'
                  : 'inline-flex min-h-12 shrink-0 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-semibold text-sw-forest transition-[background-color,transform] duration-200 ease-out hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.98]'
              }
            >
              {chip.label}
            </button>
          ))}
        </div>
      </section>

      {hasError && (
        <DesignErrorState
          title={t('common.error')}
          description={t('offline.message')}
          action={<ArrowButton onClick={retryAll}>{t('common.retry')}</ArrowButton>}
        />
      )}

      {/* One forest hero card + quiet service rows — editorial, not a
          uniform tile grid (showcase home: Rx card first). */}
      <section aria-label={t('nav.allFeatures')} className="grid gap-3 sm:gap-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="flex flex-col justify-between rounded-[1.75rem] bg-sw-forest p-6 text-sw-cream sm:rounded-[20px] sm:p-8">
          <div>
            <Eyebrow tone="lime">{t('pat3.home.rxEyebrow')}</Eyebrow>
            <p className="mt-3 max-w-md text-[1.625rem] font-medium leading-[1.2] tracking-tight">
              {t('pat3.home.rxTitle')}
            </p>
            <p className="mt-2 max-w-md text-base leading-relaxed text-sw-cream/85">
              {t('pat3.home.rxBody')}
            </p>
          </div>
          <ArrowButton
            variant="lime"
            className="mt-6 self-start"
            onClick={() => setView('prescriptions')}
          >
            {t('home.uploadPrescription')}
          </ArrowButton>
        </div>
        <div className="divide-y divide-sw-hairline rounded-[1.75rem] border border-sw-hairline bg-sw-card px-5 sm:rounded-[20px]">
          {serviceTiles.map((a) => {
            const Icon = a.icon
            return (
              <button
                key={a.view}
                type="button"
                onClick={() => setView(a.view)}
                className="group flex min-h-[4.5rem] w-full items-center gap-4 py-3 text-start transition-[opacity,transform] duration-200 ease-out hover:opacity-80 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]"
              >
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                  <Icon className="h-6 w-6" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-semibold leading-snug text-sw-forest">{a.title}</span>
                  <span className="block truncate text-base text-sw-muted">{a.desc}</span>
                </span>
                <ArrowUpRight className="h-5 w-5 shrink-0 text-sw-olive transition-transform duration-200 ease-out motion-safe:group-hover:translate-x-0.5 rtl:-scale-x-100" aria-hidden />
              </button>
            )
          })}
        </div>
      </section>

      {/* Active orders */}
      <section className={cardClass}>
        <SectionHead
          title={t('home.activeOrders')}
          caption={t('pat.realtimeAvailable')}
          onViewAll={() => setView('orders')}
          viewAllLabel={t('common.viewAll')}
        />
        {activeOrders.length === 0 ? (
          <CardEmpty
            icon={ShoppingBag}
            title={t('pat.noActiveOrders')}
            message={t('pat.noActiveOrdersMsg')}
            actionLabel={t('home.findMedicine')}
            onAction={() => setView('find-medicine')}
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-3">
            {activeOrders.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setView('order-detail', { id: o.id })}
                className={rowClass}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-lg font-semibold text-sw-forest">{o.orderCode}</span>
                  <StatusBadge status={o.status} />
                </span>
                <span className="mt-1.5 line-clamp-1 block text-base text-sw-muted">
                  {o.items.map((i) => `${i.medicineName} ×${i.quantity}`).join(', ')}
                </span>
                <span className="mt-3 flex items-center justify-between gap-2 border-t border-sw-hairline pt-3 text-base">
                  <span className="min-w-0 truncate text-sw-muted">{o.pharmacy?.name}</span>
                  <span className="shrink-0 font-semibold text-sw-forest"><Currency amount={o.totalAmount} /></span>
                </span>
                {o.delivery?.etaMinutes ? (
                  <span className="mt-2 flex items-center gap-1.5 text-sm font-medium text-sw-olive">
                    <Clock className="h-4 w-4" aria-hidden /> {t('pat2.home.eta', { minutes: o.delivery.etaMinutes })}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
        {/* Recent prescription */}
        <section className={cardClass}>
          <SectionHead
            title={t('home.recentPrescription')}
            caption={t('pat.verifiedPharmacist')}
            onViewAll={() => setView('prescriptions')}
            viewAllLabel={t('common.viewAll')}
          />
          {prescriptions.length === 0 ? (
            <CardEmpty
              icon={FileText}
              title={t('rx.empty')}
              actionLabel={t('rx.upload')}
              onAction={() => setView('prescriptions')}
            />
          ) : (
            <div className="space-y-3">
              {prescriptions.map((p) => (
                <div key={p.id} className="rounded-[1.25rem] border border-sw-hairline p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate text-lg font-semibold text-sw-forest">{p.doctorName || t('pat.unknownDoctor')}</div>
                    <StatusBadge status={p.status} />
                  </div>
                  {p.issuedAt ? (
                    <p className="mt-1 text-sm text-sw-muted">
                      {t('rx.issued')} {new Date(p.issuedAt).toLocaleDateString()}
                    </p>
                  ) : null}
                  <p className="mt-1.5 line-clamp-1 text-base text-sw-ink">
                    {(p.items || []).map((i) => i.medicineName).join(', ')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Nearby pharmacies */}
        <section className={cardClass}>
          <SectionHead
            title={t('home.nearbyPharmacies')}
            caption={t('pat.verifiedSwasth')}
            onViewAll={() => setView('pharmacies')}
            viewAllLabel={t('common.viewAll')}
          />
          {pharmacies.length === 0 ? (
            <CardEmpty icon={Store} title={t('pat.noPharmaciesNearby')} />
          ) : (
            <div className="space-y-3">
              {pharmacies.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setView('pharmacies')}
                  className={`${rowClass} flex items-start gap-3`}
                >
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                    <Store className="h-6 w-6" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-lg font-semibold text-sw-forest">{p.name}</span>
                      {p.distanceKm != null ? (
                        <span className="shrink-0 text-sm font-medium text-sw-muted">{t('pat2.common.km', { distance: p.distanceKm })}</span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-base text-sw-muted">
                      <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                      <span className="truncate">{p.address}</span>
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className="inline-flex items-center gap-1 font-semibold text-sw-forest">
                        <Star className="h-4 w-4 fill-sw-olive text-sw-olive" aria-hidden /> {p.rating.toFixed(1)}
                      </span>
                      {p.operatingHours ? <span className="text-sw-muted">{p.operatingHours}</span> : null}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Available medicines */}
        <section className={`${cardClass} lg:col-span-2 xl:col-span-1`}>
          <SectionHead
            title={t('home.availableMeds')}
            caption={t('pat.browseCatalogue')}
            onViewAll={() => setView('find-medicine')}
            viewAllLabel={t('common.viewAll')}
          />
          {medicines.length === 0 ? (
            <CardEmpty icon={Pill} title={t('pat.noMedicines')} />
          ) : (
            <div className="grid gap-3 min-[520px]:grid-cols-2">
              {medicines.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setView('medicine-detail', { id: m.id })}
                  className={rowClass}
                >
                  <span className="block truncate text-base font-semibold text-sw-forest">{m.name}</span>
                  {m.genericName ? (
                    <span className="mt-0.5 block truncate text-sm text-sw-muted">{m.genericName}</span>
                  ) : null}
                  <span className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-base font-semibold text-sw-ink"><Currency amount={m.mrp} /></span>
                    {m.prescriptionRequired ? (
                      <Sticker tone="sage" className="px-2.5 py-1">{t('pat2.common.rx')}</Sticker>
                    ) : (
                      <Sticker tone="lime" className="px-2.5 py-1">{t('med.otc')}</Sticker>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
