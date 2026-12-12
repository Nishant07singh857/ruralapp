'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import {
  FlaskConical, MapPin, Star, Clock, ShieldCheck, Home, Beaker, Droplet, FileText,
  ChevronRight, Award,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface Lab {
  id: string
  name: string
  ownerName: string | null
  address: string
  city: string | null
  state: string | null
  pincode: string | null
  distanceKm: number | null
  rating: number
  operatingHours: string | null
  homeCollection: boolean
  serviceRadiusKm: number
  verificationStatus: string
  // Present only as verified=true when admin-verified + unexpired (server).
  nabl?: { verified: boolean; number: string | null; validUntil: string | null }
}

interface LabTest {
  id: string
  name: string
  category: string
  description: string | null
  price: number
  fastingRequired: boolean
  reportTime: string | null
  sampleType: string | null
  active: boolean
}

interface LabOrder {
  id: string
  orderCode: string
  status: string
  scheduledAt: string
  price: number
  test: { id: string; name: string }
  lab: { id: string; name: string }
}

interface LabDetail extends Lab {
  tests?: LabTest[]
}

export function LabsView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [labs, setLabs] = React.useState<Lab[]>([])
  const [orders, setOrders] = React.useState<LabOrder[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<LabDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [labsRes, ordersRes] = await Promise.all([
        api.get<{ items: Lab[] }>('/labs?verifiedOnly=true'),
        api.get<{ items: LabOrder[] }>('/lab-orders').catch(() => ({ items: [] as LabOrder[] })),
      ])
      setLabs(labsRes.items || [])
      setOrders(ordersRes.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const openLab = async (l: Lab) => {
    setOpen(true)
    setLoadingDetail(true)
    setSelected(null)
    try {
      const data = await api.get<{ lab: Lab; tests: LabTest[] }>(`/labs/${l.id}`)
      setSelected({ ...data.lab, tests: data.tests })
    } catch (e: any) {
      toast.error(e.message)
      setOpen(false)
    } finally {
      setLoadingDetail(false)
    }
  }

  const bookTest = (lab: Lab, test: LabTest) => {
    setOpen(false)
    setView('lab-booking', { labId: lab.id, testId: test.id })
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <FlaskConical className="h-5 w-5 text-primary" />
          {t('lab.title')}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">{t('lab.subtitle')}</p>
      </div>

      {labs.length === 0 ? (
        <EmptyState
          icon={FlaskConical}
          title={t('pat.noLabsNearby')}
          message="Try increasing your search radius, or check back later."
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {labs.map((l) => (
            <Card
              key={l.id}
              role="button"
              tabIndex={0}
              onClick={() => openLab(l)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openLab(l)}
              className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
            >
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                    <FlaskConical className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{l.name}</div>
                    <div className="flex items-center gap-1 text-[11px] text-emerald-700 flex-wrap">
                      <ShieldCheck className="h-3 w-3" />
                      {t('ph.approved')}
                      {l.nabl?.verified && (
                        <Badge variant="outline" className="text-[10px] text-emerald-700 bg-emerald-50 border-emerald-200 px-1 py-0">
                          <Award className="h-2.5 w-2.5 mr-0.5" />
                          NABL {l.nabl.number}
                        </Badge>
                      )}
                    </div>
                  </div>
                  {l.distanceKm != null && (
                    <Badge variant="outline" className="text-[11px] tabular-nums">
                      {l.distanceKm} km
                    </Badge>
                  )}
                </div>

                <div className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span className="line-clamp-2">{l.address}{l.city ? `, ${l.city}` : ''}</span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-1 border-t border-border/40">
                  <span className="inline-flex items-center gap-1 text-amber-600">
                    <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                    <span className="font-medium">{l.rating.toFixed(1)}</span>
                  </span>
                  {l.operatingHours && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Clock className="h-3 w-3" /> {l.operatingHours}
                    </span>
                  )}
                  {l.homeCollection && (
                    <span className="inline-flex items-center gap-1 text-teal-700">
                      <Home className="h-3 w-3" /> {t('lab.homeCollection')}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* My lab orders */}
      <div className="pt-2">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" />
            {t('lab.myOrders')}
          </h2>
          {orders.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setView('lab-orders')} className="h-7 text-xs">
              {t('lab.viewOrders')}
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        {orders.length === 0 ? (
          <Card>
            <CardContent className="p-4">
              <EmptyState
                icon={Beaker}
                title={t('lab.empty')}
                message={t('pat.browseLabsMsg')}
              />
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {orders.slice(0, 3).map((o) => (
              <Card
                key={o.id}
                role="button"
                tabIndex={0}
                onClick={() => setView('lab-orders', { id: o.id })}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('lab-orders', { id: o.id })}
                className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
              >
                <CardContent className="p-3 flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-sm truncate">{o.test.name}</div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {o.orderCode} • {o.lab.name} • {new Date(o.scheduledAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={o.status} label={t(`lab.status.${o.status}`) || o.status.replace(/_/g, ' ')} />
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Lab tests dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-teal-700" />
              {selected?.name || 'Lab'}
            </DialogTitle>
            <DialogDescription>
              {selected ? (
                <span className="flex flex-wrap items-center gap-x-2 text-xs">
                  <MapPin className="h-3.5 w-3.5" />
                  {selected.address}{selected.city ? `, ${selected.city}` : ''}
                  {selected.nabl?.verified && (
                    <Badge variant="outline" className="ml-1 text-[10px] text-emerald-700 bg-emerald-50 border-emerald-200 px-1 py-0">
                      <Award className="h-2.5 w-2.5 mr-0.5" />
                      NABL {selected.nabl.number}
                      {selected.nabl.validUntil
                        ? ` • ${new Date(selected.nabl.validUntil).toLocaleDateString('en-IN')}`
                        : ''}
                    </Badge>
                  )}
                  {selected.homeCollection && (
                    <Badge variant="outline" className="ml-1 text-[10px] text-teal-700 bg-teal-50 border-teal-200 px-1 py-0">
                      <Home className="h-2.5 w-2.5 mr-0.5" />
                      {t('lab.homeCollection')}
                    </Badge>
                  )}
                </span>
              ) : (
                t('pat.loadingLab')
              )}
            </DialogDescription>
          </DialogHeader>

          {loadingDetail ? (
            <div className="space-y-2 py-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-md" />
              ))}
            </div>
          ) : selected ? (
            <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
              {(selected.tests || []).length === 0 ? (
                <EmptyState icon={Beaker} title={t('lab.noTests')} />
              ) : (
                (selected.tests || []).map((test) => (
                  <div
                    key={test.id}
                    className="rounded-lg border border-border/60 p-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3"
                  >
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="font-medium text-sm truncate flex items-center gap-1.5">
                        <Droplet className="h-3.5 w-3.5 text-rose-600" />
                        {test.name}
                      </div>
                      {test.description && (
                        <div className="text-[11px] text-muted-foreground line-clamp-2">{test.description}</div>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                        <span className="capitalize">{test.category}</span>
                        {test.sampleType && <span>• {t('lab.sampleType')}: {test.sampleType}</span>}
                        {test.reportTime && <span>• {t('lab.reportTime')}: {test.reportTime}</span>}
                        <span className={`inline-flex items-center gap-0.5 ${
                          test.fastingRequired ? 'text-amber-700' : 'text-emerald-700'
                        }`}>
                          • {test.fastingRequired ? t('lab.fastingRequired') : t('lab.fastingNotRequired')}
                        </span>
                      </div>
                      <div className="text-sm font-semibold pt-0.5"><Currency amount={test.price} /></div>
                    </div>
                    <Button
                      size="sm"
                      className="sm:w-auto"
                      onClick={() => bookTest(selected, test)}
                      aria-label={`${t('lab.bookTest')} ${test.name}`}
                    >
                      {t('lab.bookTest')}
                    </Button>
                  </div>
                ))
              )}
            </div>
          ) : (
            <EmptyState icon={FlaskConical} title={t('pat.labNotFound')} />
          )}

          <div className="flex justify-end pt-1">
            <Button variant="outline" onClick={() => setOpen(false)}>{t('common.close')}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
