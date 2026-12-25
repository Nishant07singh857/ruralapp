'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useMedicines, useOrders, usePharmacies, usePrescriptions } from '@/lib/query/hooks'
import {
  Search,
  Pill,
  FileText,
  Stethoscope,
  Store,
  ShoppingBag,
  Clock,
  Star,
  ArrowUpRight,
  FlaskConical,
} from 'lucide-react'
import {
  StatusBadge,
  Currency,
} from '@/components/app/common/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { LoadingState as DesignLoadingState, ErrorState as DesignErrorState } from '@/components/design/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import { AvatarDisc, EmptyArt, FocalStat, MetaPill, QuickTile, Rise, RowList, RowShell, SectionTitle, fmtDate, fmtRating, safeNumber } from './kit'
import { shouldShowOrderEta } from '@/lib/order-eta'

interface Order { id: string; orderCode: string; status: string; totalAmount: number; items: { medicineName: string; quantity: number }[]; pharmacy: { name: string }; delivery?: { status: string; etaMinutes: number | null } | null }
interface Pharmacy { id: string; name: string; address: string; city: string | null; distanceKm: number | null; rating: number; ratingCount?: number | null; operatingHours: string | null; verificationStatus: string }
interface Prescription { id: string; status: string; doctorName: string | null; issuedAt: string | null; items: { medicineName: string; quantity: number | null }[] }
interface Medicine { id: string; name: string; genericName: string | null; category: string | null; prescriptionRequired: boolean; mrp: number | null }

export function PatientHome() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const ordersQuery = useOrders<{ items: Order[] }>()
  const prescriptionsQuery = usePrescriptions<{ items: Prescription[] }>()
  const pharmaciesQuery = usePharmacies<{ items: Pharmacy[] }>({ verifiedOnly: true })
  const medicinesQuery = useMedicines<{ items: Medicine[] }>({ limit: 8 })
  const loading = ordersQuery.isLoading && prescriptionsQuery.isLoading && pharmaciesQuery.isLoading && medicinesQuery.isLoading
  const orders = (ordersQuery.data?.items || []).filter((x) => x.status !== 'DELIVERED' && x.status !== 'CANCELLED' && x.status !== 'REJECTED').slice(0, 3)
  const prescriptions = (prescriptionsQuery.data?.items || []).slice(0, 2)
  const pharmacies = (pharmaciesQuery.data?.items || []).slice(0, 3)
  const medicines = (medicinesQuery.data?.items || []).slice(0, 6)

  const hasError = ordersQuery.isError || prescriptionsQuery.isError || pharmaciesQuery.isError || medicinesQuery.isError
  const retryAll = () => { ordersQuery.refetch(); prescriptionsQuery.refetch(); pharmaciesQuery.refetch(); medicinesQuery.refetch() }

  const activeOrders = orders.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status))

  // Search is the hero path; voice entry lives in the top header.
  // First fold stays at 4-6 primary choices: search + these four tiles.
  // Doctors/Labs lead (one tap from home); the prescription upload is
  // merged in as the fourth tile instead of a separate focal card, and
  // My Orders lives in the active-orders section + nav below.
  const serviceTiles = [
    { icon: Stethoscope, title: t('home.consultDoctor'), desc: t('pat2.home.doctorDesc'), view: 'doctors' as const },
    { icon: FlaskConical, title: t('home.bookLab'), desc: t('lab.homeCollection'), view: 'labs' as const },
    { icon: Store, title: t('home.findPharmacy'), desc: t('pat.home.pharmacyDesc'), view: 'pharmacies' as const },
    { icon: FileText, title: t('home.uploadPrescription'), desc: t('pat3.home.rxBody'), view: 'prescriptions' as const },
  ]

  const nextOrder = activeOrders[0]

  return (
    <div className="space-y-5 pb-4 text-sw-ink sm:space-y-8">
      {/* Premium app home header block: compact greeting, one prominent
          search, category rail. Voice lives in the top header now
          (owner pins 18 Dec) — no Speak card, no bottom orb. */}
      <section className="p-focal-mint p-home-hero p-rise min-w-0 max-w-full sm:p-6">
        <Eyebrow tone="muted">{t('home.welcome')}</Eyebrow>
        <h1 className="mt-1 text-[1.5rem] leading-[1.18] font-semibold tracking-[-0.022em] text-sw-forest sm:text-[2.25rem] sm:leading-[1.1]">
          <span className="sm:hidden">{session?.name?.split(' ')[0]}</span>
          <span className="hidden sm:inline">{session?.name}</span>{' '}
          <span className="text-sw-olive">{t('pat2.home.accent')}</span>
        </h1>
        <p className="mt-1.5 text-base leading-snug text-sw-muted sm:mt-2 sm:text-lg">{t('pat.homeTagline')}</p>

        <button
          type="button"
          onClick={() => setView('find-medicine')}
          aria-label={t('home.findMedicine')}
          className="p-press mt-4 flex min-h-14 w-full items-center gap-3 rounded-full border border-sw-hairline bg-sw-card py-1.5 pe-1.5 ps-5 text-start shadow-[0_12px_32px_-20px_rgb(11_61_42/0.4)] hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none sm:mt-6"
        >
          <Search className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-base font-medium text-sw-muted"><span className="font-semibold text-sw-forest sm:hidden">{t('home.findMedicine')}</span><span className="hidden sm:inline">{t('pat2.home.searchDesc')}</span></span>
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest" aria-hidden>
            <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
          </span>
        </button>

        <div className="p-rail -mx-4 mt-3.5 px-4 sm:mx-0 sm:mt-5 sm:px-0">
          {[
            { label: t('pat3.home.chipAll'), query: '' },
            { label: `${t('pat3.home.chipFever')} · paracetamol`, query: 'paracetamol' },
            { label: `${t('pat3.home.chipBpSugar')} · antidiabetic`, query: 'antidiabetic' },
            { label: `${t('pat3.home.chipMotherChild')} · iron`, query: 'iron' },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => setView('find-medicine', chip.query ? { query: chip.query } : undefined)}
              className="p-press inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-semibold text-sw-forest hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none"
            >
              {chip.label}
            </button>
          ))}
        </div>
      </section>

      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={4} />
      ) : (
        <>
      {hasError && (
        <DesignErrorState
          title={t('common.error')}
          description={t('offline.message')}
          action={<ArrowButton onClick={retryAll}>{t('common.retry')}</ArrowButton>}
        />
      )}

      {/* Today story: the live order is the focal point when one exists */}
      {nextOrder ? (
        <section className="p-focal p-rise p-5 sm:p-6" style={{ '--d': '60ms' } as React.CSSProperties}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <Eyebrow tone="cream">{t('pat6.home.today')}</Eyebrow>
              <p className="mt-3 text-[1.5rem] leading-[1.2] font-semibold tracking-tight text-balance sm:text-[2rem]">
                {t('pat6.home.nextUp')}: {nextOrder.items?.[0]?.medicineName || nextOrder.orderCode}
              </p>
              <p className="mt-2 line-clamp-2 max-w-xl text-base leading-relaxed text-sw-cream/85">
                {(nextOrder.items || []).map((i) => `${i.medicineName} ×${i.quantity}`).join(', ')}
              </p>
              <p className="mt-1.5 text-sm font-medium tracking-wide text-sw-cream/70">{nextOrder.orderCode}</p>
            </div>
            <StatusBadge status={nextOrder.status} />
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:max-w-lg">
            <FocalStat
              icon={<Store className="h-4 w-4" aria-hidden />}
              label={t('med.pharmacy')}
              value={nextOrder.pharmacy?.name || '—'}
            />
            <FocalStat
              icon={<Clock className="h-4 w-4" aria-hidden />}
              label={shouldShowOrderEta(nextOrder.status, nextOrder.delivery?.etaMinutes) ? t('pat.etaLabel') : t('pat.totalLabel')}
              value={
                shouldShowOrderEta(nextOrder.status, nextOrder.delivery?.etaMinutes)
                  ? t('pat2.home.eta', { minutes: nextOrder.delivery!.etaMinutes! })
                  : <Currency amount={nextOrder.totalAmount} />
              }
            />
          </div>
          <ArrowButton variant="lime" className="mt-6" onClick={() => setView('order-detail', { id: nextOrder.id })}>
            {t('home.myOrders')}
          </ArrowButton>
        </section>
      ) : null}

      {/* Quick care: four primary tiles only (Doctors/Labs focal) */}
      <section aria-label={t('nav.allFeatures')}>
        <Rise delay={80}>
          <SectionTitle title={t('pat6.home.quickCare')} caption={t('pat6.home.quickCareSub')} />
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            {serviceTiles.map((a) => (
              <QuickTile key={a.view} compact icon={a.icon} title={a.title} desc={a.desc} onClick={() => setView(a.view)} />
            ))}
          </div>
        </Rise>
      </section>

      {/* Active orders as rich rows (next order already shown above) */}
      {activeOrders.filter((o) => o.id !== nextOrder?.id).length > 0 || !nextOrder ? (
      <Rise delay={100}>
        <section>
          <SectionTitle
            title={t('home.activeOrders')}
            caption={t('pat.realtimeAvailable')}
            actionLabel={t('common.viewAll')}
            onAction={() => setView('orders')}
          />
          {activeOrders.filter((o) => o.id !== nextOrder?.id).length === 0 && !nextOrder ? (
            <EmptyArt
              kind="box"
              title={t('pat.noActiveOrders')}
              sub={t('pat.noActiveOrdersMsg')}
              action={<ArrowButton onClick={() => setView('find-medicine')}>{t('home.findMedicine')}</ArrowButton>}
            />
          ) : (
            <RowList>
              {activeOrders.filter((o) => o.id !== nextOrder?.id).map((o) => (
                <RowShell
                  key={o.id}
                  leading={
                    <span className="p-disc p-disc-mint size-14">
                      <ShoppingBag className="h-7 w-7" aria-hidden />
                    </span>
                  }
                  title={o.orderCode}
                  sub={(o.items || []).map((i) => `${i.medicineName} ×${i.quantity}`).join(', ')}
                  meta={
                    <>
                      <span className="break-words">{o.pharmacy?.name}</span>
                      {shouldShowOrderEta(o.status, o.delivery?.etaMinutes) ? (
                        <MetaPill tone="mint" icon={<Clock className="h-4 w-4" aria-hidden />}>
                          {t('pat2.home.eta', { minutes: o.delivery!.etaMinutes! })}
                        </MetaPill>
                      ) : null}
                    </>
                  }
                  right={
                    <span className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="text-lg font-semibold tabular-nums text-sw-forest">
                        <Currency amount={o.totalAmount} />
                      </span>
                      <StatusBadge status={o.status} />
                    </span>
                  }
                  onClick={() => setView('order-detail', { id: o.id })}
                />
              ))}
            </RowList>
          )}
        </section>
      </Rise>
      ) : null}

      <div className="grid items-start gap-8 lg:grid-cols-2 xl:grid-cols-3">
        {/* Recent prescriptions as document rows */}
        <Rise delay={140}>
          <section>
            <SectionTitle
              title={t('home.recentPrescription')}
              caption={t('pat.verifiedPharmacist')}
              actionLabel={t('common.viewAll')}
              onAction={() => setView('prescriptions')}
            />
            {prescriptions.length === 0 ? (
              <EmptyArt
                kind="doc"
                title={t('rx.empty')}
                action={<ArrowButton onClick={() => setView('prescriptions')}>{t('rx.upload')}</ArrowButton>}
              />
            ) : (
              <RowList>
                {prescriptions.map((p) => (
                  <RowShell
                    key={p.id}
                    leading={<AvatarDisc name={p.doctorName} size="size-14" />}
                    title={p.doctorName || t('pat.unknownDoctor')}
                    sub={(p.items || []).map((i) => i.medicineName).join(', ')}
                    meta={
                      p.issuedAt ? (
                        <span>
                          {t('rx.issued')} {fmtDate(p.issuedAt)}
                        </span>
                      ) : undefined
                    }
                    right={<StatusBadge status={p.status} />}
                    onClick={() => setView('prescriptions')}
                  />
                ))}
              </RowList>
            )}
          </section>
        </Rise>

        {/* Nearby pharmacies */}
        <Rise delay={160}>
          <section>
            <SectionTitle
              title={t('home.nearbyPharmacies')}
              caption={t('pat.verifiedSwasth')}
              actionLabel={t('common.viewAll')}
              onAction={() => setView('pharmacies')}
            />
            {pharmacies.length === 0 ? (
              <EmptyArt kind="search" title={t('pat.noPharmaciesNearby')} />
            ) : (
              <RowList>
                {pharmacies.map((p) => (
                  <RowShell
                    key={p.id}
                    leading={<AvatarDisc name={p.name} size="size-14" />}
                    title={p.name}
                    sub={p.address}
                    meta={
                      <>
                        {p.ratingCount ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-sw-forest">
                            <Star className="h-4 w-4 fill-sw-olive text-sw-olive" aria-hidden /> {fmtRating(p.rating)} ({p.ratingCount})
                          </span>
                        ) : null}
                        {p.distanceKm != null && Number.isFinite(p.distanceKm) ? <span>{t('pat2.common.km', { distance: safeNumber(p.distanceKm).toFixed(1) })}</span> : null}
                        {p.operatingHours ? <span className="truncate">{p.operatingHours}</span> : null}
                      </>
                    }
                    onClick={() => setView('pharmacies')}
                  />
                ))}
              </RowList>
            )}
          </section>
        </Rise>

        {/* Available medicines */}
        <Rise delay={180} className="lg:col-span-2 xl:col-span-1">
          <section>
            <SectionTitle
              title={t('home.availableMeds')}
              caption={t('pat.browseCatalogue')}
              actionLabel={t('common.viewAll')}
              onAction={() => setView('find-medicine')}
            />
            {medicines.length === 0 ? (
              <EmptyArt kind="pill" title={t('pat.noMedicines')} />
            ) : (
              <div className="grid gap-3 min-[520px]:grid-cols-2">
                {medicines.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setView('medicine-detail', { id: m.id })}
                    className="p-card p-row p-press p-4 text-start focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none"
                  >
                    <span className="p-disc p-disc-sage mb-3 size-11">
                      <Pill className="h-6 w-6" aria-hidden />
                    </span>
                    <span className="block break-words text-base font-semibold text-sw-forest">{m.name}</span>
                    {m.genericName ? <span className="mt-0.5 block break-words text-sm text-sw-muted">{m.genericName}</span> : null}
                    <span className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-base font-semibold tabular-nums text-sw-ink">
                        <Currency amount={m.mrp} />
                      </span>
                      {m.prescriptionRequired ? (
                        <Sticker tone="sage" className="px-2.5 py-1">{t('pat2.common.rx')}</Sticker>
                      ) : (
                        <Sticker tone="white" className="bg-sw-mint px-2.5 py-1">{t('med.otc')}</Sticker>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </Rise>
      </div>
        </>
      )}
    </div>
  )
}
