'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Search, MapPin, Clock, ChevronDown, ChevronUp, Plus, AlertTriangle,
  Megaphone, Loader2, Navigation, Store, FileText, Sparkles,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, AvailabilityPill, Currency, Freshness,
  MedicineCardSkeleton,
} from '@/components/app/common/states'
import { MedicineImage } from '@/components/app/common/medicine-image'
import { toast } from 'sonner'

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
  mrp: number | null
  imageUrl?: string | null
}

interface PharmacyResult {
  pharmacyId: string
  pharmacyName: string
  pharmacyRating: number
  pharmacyAddress: string
  city: string | null
  distanceKm: number | null
  etaMinutes: number | null
  withinRadius: boolean
  quantity: number
  mrp: number
  sellingPrice: number
  availabilityStatus: string
  updatedAt: string
}

interface SearchResult {
  medicine: Medicine
  available: boolean
  pharmacyCount: number
  pharmacies: PharmacyResult[]
}

interface AiMatch {
  medicineId: string
  name: string
  genericName: string | null
  confidence: number
  reason: string
}

const DEFAULT_LAT = 28.6139
const DEFAULT_LNG = 77.209

function confidenceTier(c: number): 'high' | 'medium' | 'low' {
  if (c >= 0.75) return 'high'
  if (c >= 0.45) return 'medium'
  return 'low'
}
function confidenceClasses(c: number): string {
  const tier = confidenceTier(c)
  if (tier === 'high') return 'bg-secondary text-success border-border'
  if (tier === 'medium') return 'bg-secondary text-warning border-border'
  return 'bg-zinc-100 text-zinc-700 border-zinc-200'
}
function confidenceLabelKey(c: number): string {
  const tier = confidenceTier(c)
  if (tier === 'high') return 'ai confidence.high'
  if (tier === 'medium') return 'ai confidence.medium'
  return 'ai confidence.low'
}

function useCoords() {
  const [coords, setCoords] = React.useState<{ lat: number; lng: number } | null>(null)
  const [loading, setLoading] = React.useState(true)
  React.useEffect(() => {
    let cancelled = false
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      if (!cancelled) {
        setCoords({ lat: DEFAULT_LAT, lng: DEFAULT_LNG })
        setLoading(false)
      }
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!cancelled) {
          setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude })
          setLoading(false)
        }
      },
      () => {
        if (!cancelled) {
          setCoords({ lat: DEFAULT_LAT, lng: DEFAULT_LNG })
          setLoading(false)
        }
      },
      { timeout: 5000, maximumAge: 60000 }
    )
    return () => { cancelled = true }
  }, [])
  return { coords, loading }
}

export function FindMedicine() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)
  const { coords, loading: coordsLoading } = useCoords()

  const [query, setQuery] = React.useState('')
  const [radius, setRadius] = React.useState(15)
  const [results, setResults] = React.useState<SearchResult[]>([])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [searched, setSearched] = React.useState(false)
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({})
  const [visibleCount, setVisibleCount] = React.useState(20)

  // AI suggestions state (separate from regular search)
  const [aiMatches, setAiMatches] = React.useState<AiMatch[]>([])
  const [aiLoading, setAiLoading] = React.useState(false)
  const aiQueryRef = React.useRef('')

  const runAiMatch = React.useCallback(async (q: string) => {
    if (!q.trim() || q.trim().length < 3) {
      setAiMatches([])
      setAiLoading(false)
      return
    }
    setAiLoading(true)
    try {
      const data = await api.post<{ matches: AiMatch[] }>('/ai/medicine-match', { query: q })
      setAiMatches(Array.isArray(data?.matches) ? data.matches : [])
    } catch (e: any) {
      // Silent — AI is best-effort; do not toast error on every keystroke
      setAiMatches([])
    } finally {
      setAiLoading(false)
    }
  }, [])

  // Debounced AI match (800ms)
  React.useEffect(() => {
    const q = query.trim()
    aiQueryRef.current = q
    if (q.length < 3) {
      setAiMatches([])
      setAiLoading(false)
      return
    }
    setAiLoading(true)
    const tm = setTimeout(() => {
      // Only fire if user hasn't moved on to a different query
      if (aiQueryRef.current === q) runAiMatch(q)
    }, 800)
    return () => clearTimeout(tm)
  }, [query, runAiMatch])

  const runSearch = React.useCallback(
    async (q: string, r: number) => {
      if (!q.trim() || !coords) return
      setLoading(true)
      setError(null)
      try {
        const data = await api.post<{ medicines: Medicine[]; results: SearchResult[] }>(
          '/medicines/search',
          { query: q, lat: coords.lat, lng: coords.lng, radiusKm: r }
        )
        setResults(data.results || [])
        setSearched(true)
      } catch (e: any) {
        setError(e.message)
        toast.error(e.message)
      } finally {
        setLoading(false)
      }
    },
    [coords]
  )

  // Debounced search
  React.useEffect(() => {
    if (!query.trim() || !coords) return
    const tm = setTimeout(() => runSearch(query, radius), 350)
    return () => clearTimeout(tm)
  }, [query, coords, radius, runSearch])

  // Re-run on radius change (immediate, not debounced)
  React.useEffect(() => {
    if (!query.trim() || !coords || !searched) return
    runSearch(query, radius)
  }, [radius, coords, query, searched, runSearch])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    runSearch(query, radius)
  }

  const handleAdd = (pharmacy: PharmacyResult, medicine: Medicine) => {
    addToCart({
      pharmacyId: pharmacy.pharmacyId,
      pharmacyName: pharmacy.pharmacyName,
      medicineId: medicine.id,
      medicineName: medicine.name,
      quantity: 1,
      price: pharmacy.sellingPrice,
      mrp: pharmacy.mrp,
      prescriptionRequired: medicine.prescriptionRequired,
    })
    toast.success(t('pat.addedToCartName', { name: medicine.name }))
  }

  if (coordsLoading) return <LoadingState message={t('common.loading')} />

  return (
    <div className="space-y-4 pb-4">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold">{t('nav.findMedicine')}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t('pat.findSub')}</p>
      </div>

      {/* Search & filter card */}
      <Card>
        <CardContent className="p-4 space-y-4">
          <form onSubmit={handleSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('med.search.placeholder')}
                className="pl-9"
                aria-label={t('common.search')}
                autoFocus
              />
            </div>
            <Button type="submit" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              <span className="ml-1 hidden sm:inline">{t('common.search')}</span>
            </Button>
          </form>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <Label htmlFor="radius" className="flex items-center gap-1.5">
                <Navigation className="h-3.5 w-3.5 text-primary" />
                {t('med.search.radius')}
              </Label>
              <span className="font-medium tabular-nums">{radius} km</span>
            </div>
            <Slider
              id="radius"
              value={[radius]}
              onValueChange={(v) => setRadius(v[0])}
              min={5}
              max={50}
              step={5}
              aria-label={t('med.search.radius')}
            />
          </div>
        </CardContent>
      </Card>

      {/* AI suggestions */}
      {query.trim().length >= 3 && (aiLoading || aiMatches.length > 0) && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="h-4 w-4 text-primary" />
                {t('ai.match.title')}
              </div>
              <span className="text-[13px] text-muted-foreground">{t('ai.match.subtitle')}</span>
            </div>

            {aiLoading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground py-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                {t('ai.match.loading')}
              </div>
            ) : aiMatches.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('ai.match.empty')}</p>
            ) : (
              <ul className="space-y-2">
                {aiMatches.map((m) => (
                  <li key={m.medicineId}>
                    <button
                      type="button"
                      onClick={() => setView('medicine-detail', { id: m.medicineId })}
                      className="w-full text-left rounded-lg border border-border/60 bg-card hover:border-primary/40 hover:shadow-sm transition p-3 flex items-start gap-3"
                    >
                      <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <Sparkles className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="font-medium text-sm truncate">{m.name}</div>
                          <Badge variant="outline" className={`text-[13px] ${confidenceClasses(m.confidence)}`}>
                            {t(confidenceLabelKey(m.confidence))} · {Math.round(m.confidence * 100)}%
                          </Badge>
                        </div>
                        {m.genericName && (
                          <div className="text-[13px] text-muted-foreground mt-0.5 truncate">{m.genericName}</div>
                        )}
                        {m.reason && (
                          <div className="text-[13px] text-muted-foreground mt-1 line-clamp-2">
                            <span className="text-foreground/70 font-medium">{t('ai.match.reason')}:</span> {m.reason}
                          </div>
                        )}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {/* Results */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <MedicineCardSkeleton key={i} />)}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => runSearch(query, radius)} />
      ) : !searched ? (
        <EmptyState
          icon={Search}
          title={t('pat.startSearch')}
          message="Type a medicine name, salt (e.g. Paracetamol), or brand to see nearby availability."
        />
      ) : results.length === 0 ? (
        <EmptyState
          icon={Search}
          title={t('med.noResults')}
          message="Try a different keyword, or broadcast a request to pharmacies."
          actionLabel={t('med.broadcast')}
          onAction={() => setView('request-create', { medicineName: query })}
        />
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            {results.length} medicine{results.length > 1 ? 's' : ''} found within {radius} km
          </p>
          {results.slice(0, visibleCount).map((r) => (
            <MedicineResultCard
              key={r.medicine.id}
              result={r}
              expanded={!!expanded[r.medicine.id]}
              onToggle={() => setExpanded((p) => ({ ...p, [r.medicine.id]: !p[r.medicine.id] }))}
              onAdd={handleAdd}
              onBroadcast={() => setView('request-create', { medicineName: r.medicine.name })}
              onUploadRx={() => setView('prescriptions')}
              onDetail={() => setView('medicine-detail', { id: r.medicine.id })}
              t={t}
            />
          ))}
          {results.length > visibleCount && (
            <Button variant="outline" className="min-h-12 w-full text-base" onClick={() => setVisibleCount((c) => c + 20)}>
              Aur dikhayein / Show more ({results.length - visibleCount} bache hain)
            </Button>
          )}
        </div>
      )}

      {/* Broadcast CTA */}
      {searched && results.length > 0 && (
        <Card className="border-dashed">
          <CardContent className="p-4 flex flex-col sm:flex-row items-start sm:items-center gap-3 justify-between">
            <div>
              <div className="font-medium text-sm flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-primary" />
                {t('med.broadcast')}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Can&apos;t find what you need? Broadcast a request to all verified pharmacies in your area.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setView('request-create', { medicineName: query })}>
              <Megaphone className="h-3.5 w-3.5" />{t('pat.broadcast')}</Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function MedicineResultCard({
  result,
  expanded,
  onToggle,
  onAdd,
  onBroadcast,
  onUploadRx,
  onDetail,
  t,
}: {
  result: SearchResult
  expanded: boolean
  onToggle: () => void
  onAdd: (pharmacy: PharmacyResult, medicine: Medicine) => void
  onBroadcast: () => void
  onUploadRx: () => void
  onDetail: () => void
  t: (k: string) => string
}) {
  const m = result.medicine
  const pharmacies = result.pharmacies || []
  const visiblePharmacies = expanded ? pharmacies : pharmacies.slice(0, 3)
  const hiddenCount = Math.max(0, pharmacies.length - 3)

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-4 space-y-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <button
            onClick={onDetail}
            className="text-left flex-1 min-w-0 hover:underline flex items-start gap-3"
          >
            <MedicineImage name={m.name} imageUrl={m.imageUrl} size="md" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-base truncate">{m.name}</h3>
                {m.prescriptionRequired ? (
                  <Badge variant="outline" className="text-destructive bg-destructive/10 border-destructive/40">Rx</Badge>
                ) : (
                  <Badge variant="outline" className="text-success bg-secondary border-border">OTC</Badge>
                )}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap gap-x-2">
                {m.genericName && <span>{m.genericName}</span>}
                {m.manufacturer && <span>• {m.manufacturer}</span>}
              </div>
              <div className="text-[13px] text-muted-foreground mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                {m.strength && <span>{m.strength}</span>}
                {m.form && <span>• {m.form}</span>}
                {m.packSize && <span>• {m.packSize}</span>}
              </div>
            </div>
          </button>
          <div className="text-right shrink-0">
            <div className="text-sm font-semibold"><Currency amount={m.mrp} /></div>
            <div className="text-[13px] text-muted-foreground">MRP</div>
          </div>
        </div>

        {/* Rx warning */}
        {m.prescriptionRequired && (
          <button
            onClick={onUploadRx}
            className="w-full flex items-center gap-2 text-xs text-warning bg-secondary border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition text-left"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">{t('med.prescriptionRequired')} — Upload to attach at checkout.</span>
            <FileText className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Availability summary */}
        <div className="flex items-center gap-2 text-xs">
          <Store className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-muted-foreground">
            {result.available
              ? `${result.pharmacyCount} verified pharmac${result.pharmacyCount === 1 ? 'y' : 'ies'} nearby`
              : t('pat.noStockNearby')}
          </span>
        </div>

        {/* Pharmacy pills */}
        {visiblePharmacies.length > 0 ? (
          <div className="space-y-2">
            {visiblePharmacies.map((p) => (
              <div
                key={p.pharmacyId}
                className="rounded-lg border border-border/60 p-2.5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3"
              >
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-medium text-sm truncate">{p.pharmacyName}</div>
                    <AvailabilityPill status={p.availabilityStatus} t={t} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                    <span className="inline-flex items-center gap-0.5">
                      <MapPin className="h-3 w-3" />
                      {p.distanceKm != null ? `${p.distanceKm} km` : '—'}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-3 w-3" />
                      {p.etaMinutes != null ? `${p.etaMinutes} min` : '—'}
                    </span>
                    <span className="font-medium text-foreground">
                      <Currency amount={p.sellingPrice} />
                    </span>
                    <Freshness updatedAt={p.updatedAt} />
                  </div>
                </div>
                <Button
                  size="sm"
                  className="sm:w-auto"
                  disabled={p.availabilityStatus === 'OUT_OF_STOCK' || !p.withinRadius}
                  onClick={() => onAdd(p, m)}
                  aria-label={`${t('med.add')} ${m.name} from ${p.pharmacyName}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t('med.add')}
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-muted-foreground rounded-md bg-muted/40 px-3 py-2">
            No live stock data.{' '}
            <button onClick={onBroadcast} className="text-primary underline">{t('pat.broadcastRequest')}</button>
          </div>
        )}

        {/* Expand toggle */}
        {pharmacies.length > 3 && (
          <Collapsible open={expanded} onOpenChange={onToggle}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="w-full">
                {expanded ? (
                  <><ChevronUp className="h-3.5 w-3.5 mr-1" /> Show less</>
                ) : (
                  <><ChevronDown className="h-3.5 w-3.5 mr-1" /> Show {hiddenCount} more pharmacies</>
                )}
              </Button>
            </CollapsibleTrigger>
          </Collapsible>
        )}
      </CardContent>
    </Card>
  )
}
