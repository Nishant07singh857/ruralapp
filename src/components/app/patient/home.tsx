'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Search, Pill, FileText, Stethoscope, Store, FlaskConical, ShoppingBag,
  BookOpen, Bell, MapPin, Clock, Package, Star, ArrowRight, Loader2, HeartPulse,
} from 'lucide-react'
import {
  LoadingState, EmptyState, StatusBadge, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface Order { id: string; orderCode: string; status: string; totalAmount: number; items: { medicineName: string; quantity: number }[]; pharmacy: { name: string }; delivery?: { status: string; etaMinutes: number | null } | null }
interface Pharmacy { id: string; name: string; address: string; city: string | null; distanceKm: number | null; rating: number; operatingHours: string | null; verificationStatus: string }
interface Prescription { id: string; status: string; doctorName: string | null; issuedAt: string | null; items: { medicineName: string; quantity: number | null }[] }
interface Medicine { id: string; name: string; genericName: string | null; category: string | null; prescriptionRequired: boolean; mrp: number | null }

export function PatientHome() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const [loading, setLoading] = React.useState(true)
  const [orders, setOrders] = React.useState<Order[]>([])
  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [pharmacies, setPharmacies] = React.useState<Pharmacy[]>([])
  const [medicines, setMedicines] = React.useState<Medicine[]>([])

  React.useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      try {
        const [o, p, ph, m] = await Promise.all([
          api.get<{ items: Order[] }>('/orders').catch(() => ({ items: [] })),
          api.get<{ items: Prescription[] }>('/prescriptions').catch(() => ({ items: [] })),
          api.get<{ items: Pharmacy[] }>('/pharmacies?verifiedOnly=true').catch(() => ({ items: [] })),
          api.get<{ items: Medicine[] }>('/medicines?limit=8').catch(() => ({ items: [] })),
        ])
        if (cancelled) return
        setOrders((o.items || []).filter((x) => x.status !== 'DELIVERED' && x.status !== 'CANCELLED' && x.status !== 'REJECTED').slice(0, 3))
        setPrescriptions((p.items || []).slice(0, 2))
        setPharmacies((ph.items || []).slice(0, 3))
        setMedicines((m.items || []).slice(0, 6))
      } catch (e: any) {
        toast.error(e.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [])

  if (loading) return <LoadingState message={t('common.loading')} />

  const activeOrders = orders.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status))

  const quickActions = [
    { icon: Search, title: t('home.findMedicine'), desc: 'Search by name, salt, brand', view: 'find-medicine' as const, color: 'bg-emerald-50 text-emerald-700' },
    { icon: FileText, title: t('home.uploadPrescription'), desc: 'Upload Rx for verification', view: 'prescriptions' as const, color: 'bg-amber-50 text-amber-700' },
    { icon: Stethoscope, title: t('home.consultDoctor'), desc: 'Verified doctors, digital Rx', view: 'doctors' as const, color: 'bg-teal-50 text-teal-700' },
    { icon: Store, title: t('home.findPharmacy'), desc: 'Nearby verified pharmacies', view: 'pharmacies' as const, color: 'bg-rose-50 text-rose-700' },
    { icon: FlaskConical, title: t('home.bookLab'), desc: 'CBC, HbA1c, lipid profile', view: 'records' as const, color: 'bg-violet-50 text-violet-700' },
    { icon: ShoppingBag, title: t('home.myOrders'), desc: 'Track active orders', view: 'orders' as const, color: 'bg-sky-50 text-sky-700' },
  ]

  return (
    <div className="space-y-6">
      {/* Welcome */}
      <div className="rounded-xl bg-gradient-to-br from-primary/10 via-primary/5 to-transparent border border-primary/15 p-5 md:p-6">
        <div className="flex items-start gap-3">
          <Avatar className="h-12 w-12">
            <AvatarFallback className="bg-primary text-primary-foreground">
              {session?.name?.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase() || 'P'}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1">
            <div className="text-xs text-muted-foreground">{t('home.welcome')}</div>
            <h1 className="text-xl md:text-2xl font-semibold">{session?.name} 👋</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Your medicines, your pharmacies — all in one place.</p>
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
                  <div className="text-[11px] text-muted-foreground truncate">{a.desc}</div>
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
              <CardDescription className="text-xs">Realtime updates available</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setView('orders')}>
              {t('common.viewAll')} <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {activeOrders.length === 0 ? (
              <EmptyState
                icon={ShoppingBag}
                title="No active orders"
                message="Search for medicines or upload a prescription to start."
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
                      <div className="flex items-center gap-1 text-[11px] text-muted-foreground mt-1">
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
              <CardDescription className="text-xs">Verified by pharmacist</CardDescription>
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
              <CardDescription className="text-xs">Verified by Swasth</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setView('pharmacies')}>
              {t('common.viewAll')} <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {pharmacies.length === 0 ? (
              <EmptyState icon={Store} title="No pharmacies nearby" />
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
                      <div className="flex items-center gap-2 text-[11px] mt-1">
                        <span className="inline-flex items-center gap-0.5 text-amber-600">
                          <Star className="h-3 w-3 fill-amber-500 text-amber-500" /> {p.rating.toFixed(1)}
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
              <CardDescription className="text-xs">Browse catalogue</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setView('find-medicine')}>
              {t('common.viewAll')} <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </CardHeader>
          <CardContent>
            {medicines.length === 0 ? (
              <EmptyState icon={Pill} title="No medicines" />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {medicines.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setView('medicine-detail', { id: m.id })}
                    className="text-left rounded-lg border border-border/60 p-2.5 hover:border-primary/40 transition"
                  >
                    <div className="font-medium text-sm truncate">{m.name}</div>
                    {m.genericName && <div className="text-[11px] text-muted-foreground truncate">{m.genericName}</div>}
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-xs font-medium"><Currency amount={m.mrp} /></span>
                      {m.prescriptionRequired ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">Rx</span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">OTC</span>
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
