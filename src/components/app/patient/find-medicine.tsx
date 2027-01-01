'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import { ErrorState as DesignErrorState, LoadingState as DesignLoadingState } from '@/components/design/states'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Search,
  MapPin,
  Clock,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Megaphone,
  Loader2,
  Navigation,
  Store,
  FileText,
  Pill,
} from 'lucide-react'
import {
  AvailabilityPill,
  Currency,
  Freshness,
  MedicineCardSkeleton,
} from '@/components/app/common/states'
import { MedicineImage } from '@/components/app/common/medicine-image'
import { toast } from 'sonner'
import { EmptyArt, SortSelect, safeNumber, tOr } from './kit'
import { friendlyError } from '@/lib/friendly-error'
import { RadiusChips, INDIA_RADIUS_KM } from '@/components/app/common/radius-chips'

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

function confidenceTier(c: number): 'high' | 'medium' | 'low' {
  if (c >= 0.75) return 'high'
  if (c >= 0.45) return 'medium'
  return 'low'
}
function confidenceClasses(c: number): string {
  const tier = confidenceTier(c)
  if (tier === 'high') return 'border-transparent bg-sw-lime text-sw-forest'
  if (tier === 'medium') return 'border-transparent bg-sw-sage text-sw-forest'
  return 'border-sw-hairline bg-sw-card text-sw-muted'
}
function confidenceLabelKey(c: number): string {
  const tier = confidenceTier(c)
  if (tier === 'high') return 'ai confidence.high'
  if (tier === 'medium') return 'ai confidence.medium'
  return 'ai confidence.low'
}

/**
 * Transliteration / symptom aliases (48-term audit), client-side only:
 * a patient typing "bukhar" (or बुखार) means fever, but the catalogue
 * is indexed by generic/category words, so the search term sent is
 * the mapped catalogue word. Backend untouched. Mapped values are
 * generic/category terms the catalogue actually carries (paracetamol,
 * antacid, antidiabetic…) — not a prescription: Rx items still go
 * through the normal prescription gate, and the pharmacist verifies.
 *
 * Guard: expansion fires only when the whole query is the alias plus
 * filler words ("bukhar ki dawai", "pet dard hai"), so a real
 * medicine/brand search is never hijacked.
 */
const SYMPTOM_ALIASES: Record<string, string> = {
  // fever / pain
  bukhar: 'paracetamol',
  bukhaar: 'paracetamol',
  'बुखार': 'paracetamol',
  'sir dard': 'paracetamol',
  'daant dard': 'analgesic',
  'kamar dard': 'analgesic',
  'jod dard': 'analgesic',
  dard: 'analgesic',
  'दर्द': 'analgesic',
  sujan: 'analgesic',
  // cold / cough / allergy
  sardi: 'antiallergic',
  'सर्दी': 'antiallergic',
  khansi: 'cough',
  khasi: 'cough',
  'खांसी': 'cough',
  'gala kharab': 'cough',
  allergy: 'antiallergic',
  khujli: 'antiallergic',
  // stomach
  'pet dard': 'antacid',
  gas: 'antacid',
  acidity: 'antacid',
  kabz: 'laxative',
  dast: 'ors',
  'loose motion': 'ors',
  // chronic conditions people name by the condition, not the salt
  sugar: 'antidiabetic',
  'शुगर': 'antidiabetic',
  bp: 'antihypertensive',
  dama: 'respiratory',
  asthma: 'respiratory',
  // general
  kamzori: 'supplement',
  vitamin: 'supplement',
}

const ALIAS_FILLER = new Set([
  'ki', 'ka', 'ke', 'dawai', 'dawa', 'medicine', 'tablet', 'goli',
  'hai', 'chahiye', 'for', 'the', 'mein', 'me', 'wala', 'wali',
])

export function expandSymptomQuery(query: string): string {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!normalized) return query
  // Longest alias first so "pet dard" wins over "pet"/"dard".
  const aliases = Object.keys(SYMPTOM_ALIASES).sort((a, b) => b.length - a.length)
  for (const alias of aliases) {
    if (normalized === alias) return SYMPTOM_ALIASES[alias]
    if (normalized.startsWith(alias + ' ')) {
      const rest = normalized.slice(alias.length + 1).split(' ')
      if (rest.every((w) => ALIAS_FILLER.has(w))) return SYMPTOM_ALIASES[alias]
    }
  }
  return query
}

// No silent fallback location (item 27): without real coordinates the
// UI asks for location instead of searching around a default city.
function useCoords() {
  const [coords, setCoords] = React.useState<{ lat: number; lng: number } | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [denied, setDenied] = React.useState(false)
  const request = React.useCallback(() => {
    setLoading(true)
    setDenied(false)
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setCoords(null)
      setDenied(true)
      setLoading(false)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setLoading(false)
      },
      () => {
        setCoords(null)
        setDenied(true)
        setLoading(false)
      },
      { timeout: 5000, maximumAge: 60000 }
    )
  }, [])
  // No permission popup on mount: location is asked only when the
  // patient taps Allow location (PIN-code search works without it).
  return { coords, loading, denied, request }
}

export function FindMedicine() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)
  // Home category chips land here with a starting query.
  const initialQuery = useAppStore((s) => s.viewParams.query) || ''
  const { coords, loading: coordsLoading, denied: coordsDenied, request: requestCoords } = useCoords()

  const [query, setQuery] = React.useState(initialQuery)
  const [radius, setRadius] = React.useState(50)
  const [results, setResults] = React.useState<SearchResult[]>([])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [searched, setSearched] = React.useState(false)
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({})
  const [visibleCount, setVisibleCount] = React.useState(20)
  const [sort, setSort] = React.useState('relevance')
  const [pincode, setPincode] = React.useState('')
  const cart = useAppStore((s) => s.cart)
  const searchSeqRef = React.useRef(0)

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
      if (aiQueryRef.current !== q.trim()) return // stale response
      setAiMatches(Array.isArray(data?.matches) ? data.matches : [])
    } catch (e) {
      // Silent — AI is best-effort; do not toast error on every keystroke
      if (aiQueryRef.current === q.trim()) setAiMatches([])
    } finally {
      if (aiQueryRef.current === q.trim()) setAiLoading(false)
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
      if (!q.trim()) return
      const seq = ++searchSeqRef.current
      setLoading(true)
      setError(null)
      setVisibleCount(20)
      try {
        const data = await api.post<{ medicines: Medicine[]; results: SearchResult[] }>(
          '/medicines/search',
          {
            query: expandSymptomQuery(q),
            ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
            ...(!coords && /^[1-9]\d{5}$/.test(pincode.trim()) ? { pincode: pincode.trim() } : {}),
            radiusKm: r,
            sortBy: sort === 'price' ? 'price' : 'distance',
          }
        )
        if (searchSeqRef.current !== seq) return // stale response
        setResults((Array.isArray(data?.results) ? data.results : []).filter((r) => r?.medicine?.id))
        setSearched(true)
      } catch (e) {
        if (searchSeqRef.current !== seq) return
        setError(friendlyError(e))
      } finally {
        if (searchSeqRef.current === seq) setLoading(false)
      }
    },
    [coords, pincode, sort]
  )

  // One debounced effect for query/radius/location changes (the old
  // pair double-fired and raced).
  React.useEffect(() => {
    if (!query.trim()) return
    const tm = setTimeout(() => runSearch(query, radius), 350)
    return () => clearTimeout(tm)
  }, [query, coords, radius, pincode, runSearch])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    runSearch(query, radius)
  }

  // Price dekh kar book: chuni pharmacy se cart mein dal kar seedha
  // cart/checkout flow par le jao (Rx gate checkout par lagta hai).
  const handleBook = (pharmacy: PharmacyResult, medicine: Medicine) => {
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
    setView('cart')
  }

  return (
    <div className="space-y-6 pb-4 text-sw-ink sm:space-y-8">
      <div>
        <Eyebrow>{t('pat2.find.eyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[2rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.375rem]">
          {t('nav.findMedicine')}{' '}
          <span className="text-sw-olive">{t('pat2.find.accent')}</span>
        </h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-sw-muted">{t('pat.findSub')}</p>
      </div>

      {/* Search & filter panel */}
      <section className="p-focal-mint p-rise p-4 sm:p-6">
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 rounded-2xl border border-input bg-sw-card p-1.5 focus-within:ring-[3px] focus-within:ring-sw-olive/50"
        >
          <Search className="ms-3 h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
          <input
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('med.search.placeholder')}
            className="min-h-12 min-w-0 flex-1 border-0 bg-transparent px-1 text-[17px] text-sw-ink outline-none placeholder:text-sw-muted focus-visible:outline-none"
            aria-label={t('common.search')}
          />
          <button
            type="submit"
            disabled={loading}
            aria-label={t('common.search')}
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-lime outline-none transition-[background-color,transform] duration-200 hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-95 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Search className="h-5 w-5" aria-hidden />}
          </button>
        </form>
        <p className="mt-3 px-2 text-base leading-relaxed text-sw-forest">{t('pat2.find.searchHint')}</p>
        {expandSymptomQuery(query) !== query.trim() && query.trim() ? (
          <p role="status" className="mt-3 flex items-start gap-2 rounded-card bg-sw-card px-4 py-3 text-base leading-relaxed text-sw-forest">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <span>{t('pat.symptomNotice', { term: expandSymptomQuery(query), query: query.trim() })}</span>
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-2 px-2">
          <label className="flex min-h-12 items-center gap-2 rounded-2xl border border-input bg-sw-card px-4">
            <MapPin className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
            <span className="sr-only">{t('pat.pincodeSearch')}</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={t('reg.pincode')}
              aria-label={t('pat.pincodeSearch')}
              className="w-24 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted"
            />
          </label>
          {!coords ? (
            <button type="button" onClick={requestCoords} className="pressable inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-semibold text-sw-forest outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              <Navigation className="h-5 w-5" aria-hidden /> {t('geo.allowLocation')}
            </button>
          ) : null}
          {!coords && !/^[1-9]\d{5}$/.test(pincode.trim()) ? (
            <span className="text-sm leading-relaxed text-sw-muted">{t('pat.noLocationNote')}</span>
          ) : null}
        </div>

        <div className="mt-5 space-y-2 px-2">
          <Label className="flex items-center gap-2 text-base font-semibold text-sw-forest">
            <Navigation className="h-5 w-5 text-sw-forest" aria-hidden />
            {t('parchi.radiusChipsLabel')}
          </Label>
          <RadiusChips value={radius} onChange={setRadius} />
        </div>
      </section>

      {coordsLoading ? (
        <DesignLoadingState label={t('common.loading')} rows={3} />
      ) : null}

      {coordsDenied && !coords ? (
        <p role="status" className="rounded-card bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-forest">
          {t('geo.locationNeededBody')}
        </p>
      ) : null}

      {/* AI suggestions */}
      {query.trim().length >= 3 && (aiLoading || aiMatches.length > 0) && (
        <section className="p-card p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2 text-xl font-semibold text-sw-forest">
              <Pill className="h-6 w-6 text-sw-olive" aria-hidden />
              {t('ai.match.title')}
            </h2>
            <span className="text-base text-sw-muted">{t('ai.match.subtitle')}</span>
          </div>

          {aiLoading ? (
            <div className="flex items-center gap-2 py-3 text-base text-sw-muted">
              <Loader2 className="h-5 w-5 animate-spin text-sw-olive" aria-hidden />
              {t('ai.match.loading')}
            </div>
          ) : aiMatches.length === 0 ? (
            <p className="py-2 text-base text-sw-muted">{t('ai.match.empty')}</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {aiMatches.map((m) => (
                <li key={m.medicineId}>
                  <button
                    type="button"
                    onClick={() => setView('medicine-detail', { id: m.medicineId })}
                    className="flex w-full items-start gap-3 p-card p-4 text-start transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]"
                  >
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                      <Pill className="h-6 w-6" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 break-words text-lg font-semibold text-sw-forest">{m.name}</span>
                        <span className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${confidenceClasses(m.confidence)}`}>
                          {t(confidenceLabelKey(m.confidence))}
                        </span>
                      </span>
                      {m.genericName && (
                        <span className="mt-0.5 block break-words text-base text-sw-muted">{m.genericName}</span>
                      )}
                      {m.reason && (
                        <span className="mt-1 line-clamp-2 block text-base leading-relaxed text-sw-muted">
                          <span className="font-semibold text-sw-forest">{t('ai.match.reason')}:</span> {m.reason}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Results */}
      {loading ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <MedicineCardSkeleton key={i} />)}
        </div>
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton onClick={() => runSearch(query, radius)}>{t('common.retry')}</ArrowButton>}
        />
      ) : !searched ? (
        <EmptyArt kind="search"
         
          title={t('pat.startSearch')}
          sub={t('pat2.find.startMsg')}
        />
      ) : results.length === 0 ? (
        <EmptyArt kind="search"
         
          title={t('med.noResults')}
          sub={t('pat2.find.noResultsMsg')}
          action={
            <ArrowButton onClick={() => setView('request-create', { medicineName: query })}>
              {t('med.broadcast')}
            </ArrowButton>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-base text-sw-muted" role="status">
              {radius >= INDIA_RADIUS_KM
                ? t('parchi.searchResultsIndia', { count: results.length })
                : t('pat2.find.resultsCount', { count: results.length, radius })}
            </p>
            <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
              options={[
                { value: 'relevance', label: tOr(t, 'pat2.find.sortRelevance', 'Best match') },
                { value: 'price', label: tOr(t, 'pat2.find.sortPrice', 'Lowest price') },
                { value: 'distance', label: t('pat.sortNearest') },
                { value: 'name', label: t('pat.sortName') },
              ]} />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            {[...results].sort((a, b) => {
              const best = (r: SearchResult) => (r.pharmacies || []).filter((x) => x.availabilityStatus !== 'OUT_OF_STOCK')
              if (sort === 'price') {
                const pa = Math.min(...best(a).map((x) => safeNumber(x.sellingPrice, Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER)
                const pb = Math.min(...best(b).map((x) => safeNumber(x.sellingPrice, Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER)
                return pa - pb
              }
              if (sort === 'distance') {
                const da = Math.min(...best(a).map((x) => safeNumber(x.distanceKm, Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER)
                const db = Math.min(...best(b).map((x) => safeNumber(x.distanceKm, Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER)
                return da - db
              }
              if (sort === 'name') return String(a.medicine.name || '').localeCompare(String(b.medicine.name || ''))
              return 0
            }).slice(0, visibleCount).map((r) => (
              <MedicineResultCard
                key={r.medicine.id}
                result={r}
                expanded={!!expanded[r.medicine.id]}
                onToggle={() => setExpanded((p) => ({ ...p, [r.medicine.id]: !p[r.medicine.id] }))}
                cartQty={(pharmacyId: string, medicineId: string) =>
                  cart.filter((c) => c.pharmacyId === pharmacyId && c.medicineId === medicineId).reduce((n, c) => n + c.quantity, 0)}
                onBook={handleBook}
                sort={sort}
                onBroadcast={() => setView('request-create', { medicineName: r.medicine.name })}
                onUploadRx={() => setView('prescriptions')}
                onDetail={() => setView('medicine-detail', { id: r.medicine.id })}
                t={t}
              />
            ))}
          </div>
          {results.length > visibleCount && (
            <Button variant="outline" className="min-h-14 w-full text-base" onClick={() => setVisibleCount((c) => c + 20)}>
              {t('pat2.find.showMore', { count: results.length - visibleCount })}
            </Button>
          )}
        </div>
      )}

      {/* Broadcast CTA */}
      {searched && results.length > 0 && (
        <section className="flex flex-col items-start justify-between gap-4 rounded-card bg-sw-mint p-5 sm:flex-row sm:items-center sm:p-6">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold text-sw-forest">
              <Megaphone className="h-6 w-6 text-sw-forest" aria-hidden />
              {t('med.broadcast')}
            </h2>
            <p className="mt-1 max-w-xl text-base leading-relaxed text-sw-muted">
              {t('pat2.find.broadcastMsg')}
            </p>
          </div>
          <ArrowButton variant="outline" className="shrink-0" onClick={() => setView('request-create', { medicineName: query })}>
            {t('pat.broadcast')}
          </ArrowButton>
        </section>
      )}
    </div>
  )
}

function MedicineResultCard({
  result,
  expanded,
  onToggle,
  onBook,
  sort,
  cartQty,
  onBroadcast,
  onUploadRx,
  onDetail,
  t,
}: {
  result: SearchResult
  expanded: boolean
  onToggle: () => void
  onBook: (pharmacy: PharmacyResult, medicine: Medicine) => void
  sort: string
  cartQty: (pharmacyId: string, medicineId: string) => number
  onBroadcast: () => void
  onUploadRx: () => void
  onDetail: () => void
  t: (k: string, vars?: Record<string, string | number>) => string
}) {
  const m = result.medicine
  const pharmacies = [...(result.pharmacies || [])].sort((a, b) =>
    sort === 'price'
      ? (a.availabilityStatus === 'OUT_OF_STOCK' ? 1 : 0) - (b.availabilityStatus === 'OUT_OF_STOCK' ? 1 : 0)
        || safeNumber(a.sellingPrice) - safeNumber(b.sellingPrice)
      : sort === 'distance'
        ? safeNumber(a.distanceKm, Number.MAX_SAFE_INTEGER) - safeNumber(b.distanceKm, Number.MAX_SAFE_INTEGER)
        : 0)
  const visiblePharmacies = expanded ? pharmacies : pharmacies.slice(0, 3)
  const hiddenCount = Math.max(0, pharmacies.length - 3)

  return (
    <article className="p-card p-rise space-y-4 p-5">
      {/* Header: photo first */}
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={onDetail}
          className="flex min-w-0 flex-1 items-start gap-4 rounded-card text-start focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
        >
          <MedicineImage name={m.name} imageUrl={m.imageUrl} size="lg" />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-xl font-semibold leading-snug text-sw-forest">{m.name}</span>
              {m.prescriptionRequired ? (
                <Sticker tone="sage" className="px-2.5 py-1">{t('pat2.common.rx')}</Sticker>
              ) : (
                <Sticker tone="lime" className="px-2.5 py-1">{t('med.otc')}</Sticker>
              )}
            </span>
            {(m.genericName || m.manufacturer) && (
              <span className="mt-1 block text-base leading-relaxed text-sw-muted">
                {[m.genericName, m.manufacturer].filter(Boolean).join(' • ')}
              </span>
            )}
            {(m.strength || m.form || m.packSize) && (
              <span className="mt-2.5 flex flex-wrap gap-1.5">
                {[m.strength, m.form, m.packSize].filter(Boolean).map((chip) => (
                  <Sticker key={chip as string} tone="white" className="px-3 py-1">{chip}</Sticker>
                ))}
              </span>
            )}
          </span>
        </button>
        <div className="shrink-0 text-end">
          <div className="text-xl font-semibold text-sw-forest"><Currency amount={m.mrp} /></div>
          <div className="text-sm text-sw-muted">{t('pat2.common.mrp')}</div>
        </div>
      </div>

      {/* Rx gate */}
      {m.prescriptionRequired && (
        <button
          type="button"
          onClick={onUploadRx}
          className="flex min-h-14 w-full items-center gap-3 rounded-card bg-sw-mint px-4 py-3 text-start text-base leading-relaxed text-sw-forest transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]"
        >
          <AlertTriangle className="h-6 w-6 shrink-0 text-sw-forest" aria-hidden />
          <span className="flex-1">
            <span className="font-semibold">{t('med.prescriptionRequired')}</span>
            {' — '}{t('pat2.find.rxUploadNote')}
          </span>
          <FileText className="h-6 w-6 shrink-0" aria-hidden />
        </button>
      )}

      {/* Availability summary */}
      <div className="flex items-center gap-2 text-base">
        <Store className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
        <span className="text-sw-muted">
          {result.available
            ? t('pat2.find.pharmaciesNearby', { count: result.pharmacyCount })
            : t('pat.noStockNearby')}
        </span>
      </div>

      {/* Pharmacy rows */}
      {visiblePharmacies.length > 0 ? (
        <div className="space-y-3">
          {visiblePharmacies.map((p) => (
            <div
              key={p.pharmacyId}
              className="flex flex-col gap-3 rounded-card border border-sw-hairline p-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 break-words text-lg font-semibold text-sw-forest">{p.pharmacyName}</div>
                  <AvailabilityPill status={p.availabilityStatus} t={t} />
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-base text-sw-muted">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-4 w-4" aria-hidden />
                    {p.distanceKm != null && Number.isFinite(p.distanceKm) ? t('pat2.common.km', { distance: safeNumber(p.distanceKm).toFixed(1) }) : '—'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-4 w-4" aria-hidden />
                    {p.etaMinutes != null ? t('pat2.common.min', { minutes: p.etaMinutes }) : '—'}
                  </span>
                  <span className="text-lg font-semibold text-sw-forest">
                    <Currency amount={p.sellingPrice} />
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Pill className="h-4 w-4" aria-hidden />
                    {p.availabilityStatus === 'OUT_OF_STOCK' || p.quantity <= 0
                      ? t('phdash.notAvailable')
                      : t('parchi.stockLeft', { n: p.quantity })}
                  </span>
                  <Freshness updatedAt={p.updatedAt} />
                </div>
              </div>
              <ArrowButton
                size="sm"
                className="shrink-0"
                disabled={p.availabilityStatus === 'OUT_OF_STOCK' || p.quantity <= 0}
                onClick={() => onBook(p, m)}
                aria-label={t('parchi.bookFrom', { name: m.name, pharmacy: p.pharmacyName })}
              >
                {cartQty(p.pharmacyId, m.id) > 0 ? t('pat.inCart', { count: cartQty(p.pharmacyId, m.id) }) : t('parchi.book')}
              </ArrowButton>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-card bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-muted">
          {t('pat2.find.noLiveStock')}{' '}
          <button
            type="button"
            onClick={onBroadcast}
            className="inline-flex min-h-12 items-center font-semibold text-sw-olive underline underline-offset-4"
          >
            {t('pat.broadcastRequest')}
          </button>
        </div>
      )}

      {/* Expand toggle */}
      {pharmacies.length > 3 && (
        <Collapsible open={expanded} onOpenChange={onToggle}>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="min-h-12 w-full text-base">
              {expanded ? (
                <><ChevronUp className="h-5 w-5" aria-hidden /> {t('pat.showLess')}</>
              ) : (
                <><ChevronDown className="h-5 w-5" aria-hidden /> {t('pat2.find.showMorePharmacies', { count: hiddenCount })}</>
              )}
            </Button>
          </CollapsibleTrigger>
        </Collapsible>
      )}
    </article>
  )
}
