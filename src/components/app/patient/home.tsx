'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useMedicines, useOrders, usePharmacies, usePrescriptions } from '@/lib/query/hooks'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Search, Pill, FileText, Stethoscope, Store, ShoppingBag,
  BookOpen, Bell, MapPin, Clock, Package, Star, ArrowRight, Loader2, HeartPulse, Mic,
} from 'lucide-react'
import {
  LoadingState, EmptyState, StatusBadge, Currency, Freshness,
} from '@/components/app/common/states'
import { VOICE_AUTOSTART_KEY } from './voice-hero'

interface Order { id: string; orderCode: string; status: string; totalAmount: number; items: { medicineName: string; quantity: number }[]; pharmacy: { name: string }; delivery?: { status: string; etaMinutes: number | null } | null }
interface Pharmacy { id: string; name: string; address: string; city: string | null; distanceKm: number | null; rating: number; operatingHours: string | null; verificationStatus: string }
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
  const loading = ordersQuery.isLoading || prescriptionsQuery.isLoading || pharmaciesQuery.isLoading || medicinesQuery.isLoading
  const orders = (ordersQuery.data?.items || []).filter((x) => x.status !== 'DELIVERED' && x.status !== 'CANCELLED' && x.status !== 'REJECTED').slice(0, 3)
  const prescriptions = (prescriptionsQuery.data?.items || []).slice(0, 2)
  const pharmacies = (pharmaciesQuery.data?.items || []).slice(0, 3)
  const medicines = (medicinesQuery.data?.items || []).slice(0, 6)

  if (loading) return <LoadingState message={t('common.loading')} />

  const activeOrders = orders.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status))

  const quickActions = [
    { icon: Search, title: t('home.findMedicine'), desc: 'Search by name, salt, brand', view: 'find-medicine' as const, color: 'bg-secondary text-success' },
    { icon: Mic, title: t('ai.voice.title'), desc: t('pat.home.voiceDesc'), view: 'voice-order' as const, color: 'bg-destructive/10 text-destructive' },
    { icon: FileText, title: t('home.uploadPrescription'), desc: t('pat.home.rxDesc'), view: 'prescriptions' as const, color: 'bg-secondary text-warning' },
    { icon: Stethoscope, title: t('home.consultDoctor'), desc: 'Verified doctors, digital Rx', view: 'doctors' as const, color: 'bg-secondary text-success' },
    { icon: Store, title: t('home.findPharmacy'), desc: t('pat.home.pharmacyDesc'), view: 'pharmacies' as const, color: 'bg-destructive/10 text-destructive' },
    { icon: ShoppingBag, title: t('home.myOrders'), desc: t('pat.home.ordersDesc'), view: 'orders' as const, color: 'bg-secondary text-info' },
  ]

  return (
    <div className="space-y-6">
      {/* Voice hero: app khole, bas click, bole "hamko ye chiz chahiye" */}
      <button
        type="button"
        onClick={() => {
          try { sessionStorage.setItem(VOICE_AUTOSTART_KEY, '1') } catch { /* ignore */ }
          setView('voice-order')
        }}
        aria-label={t('voice.hero.button')}
        className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-primary bg-primary px-6 py-8 text-center text-primary-foreground shadow-lg transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
      >
        <span className="flex h-24 w-24 items-center justify-center rounded-full bg-primary-foreground/15">
          <Mic className="h-12 w-12" aria-hidden />
        </span>
        <span className="text-2xl font-bold md:text-3xl">{t('voice.hero.button')}</span>
        <span className="text-base opacity-90">{t('voice.hero.sub')}</span>
      </button>

      {/* Welcome */}
      <div className="rounded-xl bg-secondary border border-border p-5 md:p-6">
        <div className="flex items-start gap-3">
          <Avatar className="h-12 w-12">
            <AvatarFallback className="bg-primary text-primary-foreground">
              {session?.name?.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase() || 'P'}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1">
            <div className="text-xs text-muted-foreground">{t('home.welcome')}</div>
            <h1 className="text-xl md:text-2xl font-semibold">{session?.name} 👋</h1>
            <p className="text-sm text-muted-foreground mt-0.5">{t('pat.homeTagline')}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-4">
          {quickActions.map((a) => {
            const Icon = a.icon
            return (
              <button
                key={a.view}
                onClick={() => setView(a.view)}
                className="group flex items-center gap-3 rounded-lg bg-card border border-border/60 p-3 text-left hover:border-primary/40 hover:shadow-sm transition"
              >
                <div className={`h-9 w-9 rounded-lg flex items-center justify-center ${a.color}`}>
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{a.title}</div>
                  <div className="text-[13px] text-muted-foreground truncate">{a.desc}</div>
                </div>
                <ArrowRight className="h-3.5 w-3.5 text-muted-foreground group-hover:translate-x-0.5 transition" />
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Active orders */}
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">{t('home.activeOrders')}</CardTitle>
              <CardDescription className="text-xs">{t('pat.realtimeAvailable')}</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setView('orders')}>
              {t('common.viewAll')} <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {activeOrders.length === 0 ? (
              <EmptyState
                icon={ShoppingBag}
                title={t('pat.noActiveOrders')}
                message={t('pat.noActiveOrdersMsg')}
                actionLabel={t('home.findMedicine')}
                onAction={() => setView('find-medicine')}
              />
            ) : (
              <div className="space-y-2">
                {activeOrders.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => setView('order-detail', { id: o.id })}
                    className="w-full text-left rounded-lg border border-border/60 p-3 hover:border-primary/40 transition"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium text-sm">{o.orderCode}</div>
                      <StatusBadge status={o.status} />
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 line-clamp-1">
                      {o.items.map((i) => `${i.medicineName} ×${i.quantity}`).join(', ')}
                    </div>
                    <div className="flex items-center justify-between text-xs mt-1.5">
                      <span>{o.pharmacy?.name}</span>
                      <span className="font-medium"><Currency amount={o.totalAmount} /></span>
                    </div>
                    {o.delivery?.etaMinutes && (
                      <div className="flex items-center gap-1 text-[13px] text-muted-foreground mt-1">
                        <Clock className="h-3 w-3" /> ETA ~{o.delivery.etaMinutes} min
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent prescription */}
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">{t('home.recentPrescription')}</CardTitle>
              <CardDescription className="text-xs">{t('pat.verifiedPharmacist')}</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setView('prescriptions')}>
              {t('common.viewAll')} <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {prescriptions.length === 0 ? (
              <EmptyState
                icon={FileText}
                title={t('rx.empty')}
                actionLabel={t('rx.upload')}
                onAction={() => setView('prescriptions')}
              />
            ) : (
              <div className="space-y-2">
                {prescriptions.map((p) => (
                  <div key={p.id} className="rounded-lg border border-border/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium text-sm">{p.doctorName || 'Doctor'}</div>
                      <StatusBadge status={p.status} />
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {p.issuedAt && <span>Issued {new Date(p.issuedAt).toLocaleDateString()}</span>}
                    </div>
                    <div className="text-xs mt-1 line-clamp-1">
                      {(p.items || []).map((i) => i.medicineName).join(', ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Nearby pharmacies */}
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">{t('home.nearbyPharmacies')}</CardTitle>
              <CardDescription className="text-xs">{t('pat.verifiedSwasth')}</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setView('pharmacies')}>
              {t('common.viewAll')} <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {pharmacies.length === 0 ? (
              <EmptyState icon={Store} title={t('pat.noPharmaciesNearby')} />
            ) : (
              <div className="space-y-2">
                {pharmacies.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setView('pharmacies')}
                    className="w-full text-left rounded-lg border border-border/60 p-3 hover:border-primary/40 transition flex items-start gap-3"
                  >
                    <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <Store className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-medium text-sm truncate">{p.name}</div>
                        {p.distanceKm != null && <span className="text-xs text-muted-foreground">{p.distanceKm} km</span>}
                      </div>
                      <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                        <MapPin className="h-3 w-3" />
                        <span className="truncate">{p.address}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[13px] mt-1">
                        <span className="inline-flex items-center gap-0.5 text-warning">
                          <Star className="h-3 w-3 fill-[#f2c14e] text-[#f2c14e]" /> {p.rating.toFixed(1)}
                        </span>
                        {p.operatingHours && <span className="text-muted-foreground">{p.operatingHours}</span>}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Available medicines */}
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">{t('home.availableMeds')}</CardTitle>
              <CardDescription className="text-xs">{t('pat.browseCatalogue')}</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setView('find-medicine')}>
              {t('common.viewAll')} <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {medicines.length === 0 ? (
              <EmptyState icon={Pill} title={t('pat.noMedicines')} />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {medicines.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setView('medicine-detail', { id: m.id })}
                    className="text-left rounded-lg border border-border/60 p-2.5 hover:border-primary/40 transition"
                  >
                    <div className="font-medium text-sm truncate">{m.name}</div>
                    {m.genericName && <div className="text-[13px] text-muted-foreground truncate">{m.genericName}</div>}
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-xs font-medium"><Currency amount={m.mrp} /></span>
                      {m.prescriptionRequired ? (
                        <span className="text-[13px] px-1.5 py-0.5 rounded bg-destructive/10 text-destructive">Rx</span>
                      ) : (
                        <span className="text-[13px] px-1.5 py-0.5 rounded bg-secondary text-success">OTC</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
