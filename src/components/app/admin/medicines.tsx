'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Pill, RefreshCw, Search, Package, FlaskConical, ShoppingCart, Tag, Sparkles, Loader2,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Currency,
} from '@/components/app/common/states'
import { MedicineImage } from '@/components/app/common/medicine-image'
import { toast } from 'sonner'

interface Medicine {
  id: string
  name: string
  genericName?: string | null
  composition?: string | null
  manufacturer?: string | null
  strength?: string | null
  form?: string | null
  packSize?: string | null
  category?: string | null
  prescriptionRequired: boolean
  schedule?: string | null
  mrp?: number | null
  imageUrl?: string | null
}

type RxFilter = 'all' | 'rx' | 'otc'

export function AdminMedicines() {
  const t = useT()

  const [medicines, setMedicines] = React.useState<Medicine[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [rxFilter, setRxFilter] = React.useState<RxFilter>('all')
  const [generatingId, setGeneratingId] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Medicine[]; total: number }>('/medicines?limit=200')
      setMedicines(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const generateImage = async (m: Medicine) => {
    setGeneratingId(m.id)
    try {
      const res = await api.post<{ imageUrl: string }>(`/medicines/${m.id}/image`)
      // Update local state in place
      setMedicines((prev) => prev.map((x) => x.id === m.id ? { ...x, imageUrl: res.imageUrl } : x))
      toast.success(t('med.image.generated'))
    } catch (e: any) {
      toast.error(e?.message || t('med.image.failed'))
    } finally {
      setGeneratingId(null)
    }
  }

  const filtered = medicines.filter((m) => {
    if (rxFilter === 'rx' && !m.prescriptionRequired) return false
    if (rxFilter === 'otc' && m.prescriptionRequired) return false
    if (search.trim()) {
      const q = search.toLowerCase()
      return [m.name, m.genericName, m.composition, m.manufacturer, m.category]
        .filter(Boolean).some((v) => (v as string).toLowerCase().includes(q))
    }
    return true
  })

  const categories = React.useMemo(() => {
    const set = new Set<string>()
    for (const m of medicines) if (m.category) set.add(m.category)
    return set.size
  }, [medicines])

  const rxCount = medicines.filter((m) => m.prescriptionRequired).length
  const otcCount = medicines.length - rxCount

  const stats = [
    { label: 'Total medicines', value: medicines.length, icon: Pill, color: 'text-success bg-secondary' },
    { label: 'Rx required', value: rxCount, icon: FlaskConical, color: 'text-destructive bg-destructive/10' },
    { label: 'OTC', value: otcCount, icon: ShoppingCart, color: 'text-success bg-secondary' },
    { label: 'Categories', value: categories, icon: Tag, color: 'text-warning bg-secondary' },
  ]

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Pill className="h-5 w-5 text-primary" />
            {t('admin.medicines')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Read-only medicine master catalogue (top 200). Editing is on the V2 roadmap.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {/* Stats */}
      {!loading && !error && medicines.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {stats.map((s, i) => (
            <Card key={i}>
              <CardContent className="p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground line-clamp-1">{s.label}</span>
                  <span className={`h-7 w-7 rounded-md flex items-center justify-center ${s.color}`}>
                    <s.icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="text-xl font-semibold tabular-nums">{s.value}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder="Search by name, salt, manufacturer, category…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            aria-label="Search medicines"
          />
        </div>
        <Select value={rxFilter} onValueChange={(v) => setRxFilter(v as RxFilter)}>
          <SelectTrigger className="w-[160px]" aria-label="Filter by prescription">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All medicines</SelectItem>
            <SelectItem value="rx">Rx only</SelectItem>
            <SelectItem value="otc">OTC only</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Pill}
          title={search || rxFilter !== 'all' ? 'No matching medicines' : 'No medicines in catalogue'}
          message={search || rxFilter !== 'all' ? 'Try adjusting your filters.' : 'Medicines will appear here once loaded.'}
        />
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden lg:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Image</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Generic</TableHead>
                    <TableHead>Composition</TableHead>
                    <TableHead>Manufacturer</TableHead>
                    <TableHead>Strength</TableHead>
                    <TableHead>Form</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">MRP</TableHead>
                    <TableHead className="text-right">Image</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.slice(0, 100).map((m) => (
                    <TableRow key={m.id}>
                      <TableCell>
                        <MedicineImage name={m.name} imageUrl={m.imageUrl} size="sm" />
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-sm">{m.name}</div>
                        {m.packSize && <div className="text-[13px] text-muted-foreground">{m.packSize}</div>}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{m.genericName || '—'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{m.composition || '—'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{m.manufacturer || '—'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{m.strength || '—'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground capitalize">{m.form || '—'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{m.category || '—'}</TableCell>
                      <TableCell>
                        {m.prescriptionRequired ? (
                          <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40 text-[13px]">
                            <FlaskConical className="h-3 w-3 mr-1" />Rx
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="bg-secondary text-success border-border text-[13px]">
                            <ShoppingCart className="h-3 w-3 mr-1" />OTC
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm">
                        {m.mrp != null ? <Currency amount={m.mrp} /> : '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={generatingId === m.id}
                          onClick={() => generateImage(m)}
                          aria-label={t('med.image.generate')}
                        >
                          {generatingId === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                          <span className="ml-1 hidden xl:inline">{m.imageUrl ? 'Regenerate' : t('med.image.generate')}</span>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Mobile cards */}
          <div className="lg:hidden grid gap-3">
            {filtered.slice(0, 100).map((m) => (
              <Card key={m.id}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <MedicineImage name={m.name} imageUrl={m.imageUrl} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-sm truncate flex items-center gap-1.5">
                        <Pill className="h-3.5 w-3.5 text-primary" />{m.name}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {m.genericName ? `${m.genericName}` : m.composition || '—'}
                      </div>
                    </div>
                    {m.prescriptionRequired ? (
                      <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40 text-[13px] shrink-0">
                        <FlaskConical className="h-3 w-3 mr-1" />Rx
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="bg-secondary text-success border-border text-[13px] shrink-0">
                        <ShoppingCart className="h-3 w-3 mr-1" />OTC
                      </Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground">
                    {m.manufacturer && <div>Manufacturer: <span className="text-foreground">{m.manufacturer}</span></div>}
                    {m.strength && <div>Strength: <span className="text-foreground">{m.strength}</span></div>}
                    {m.form && <div>Form: <span className="text-foreground capitalize">{m.form}</span></div>}
                    {m.category && <div>Category: <span className="text-foreground">{m.category}</span></div>}
                    {m.packSize && <div>Pack: <span className="text-foreground">{m.packSize}</span></div>}
                  </div>
                  {m.mrp != null && (
                    <div className="flex items-center justify-between text-sm pt-1.5 border-t border-border/40">
                      <span className="text-xs text-muted-foreground">MRP</span>
                      <span className="font-semibold tabular-nums"><Currency amount={m.mrp} /></span>
                    </div>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={generatingId === m.id}
                    onClick={() => generateImage(m)}
                  >
                    {generatingId === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {m.imageUrl ? 'Regenerate image' : t('med.image.generate')}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>

          {filtered.length > 100 && (
            <p className="text-xs text-muted-foreground text-center pt-2 inline-flex items-center justify-center gap-1">
              <Package className="h-3 w-3" />
              Showing first 100 of {filtered.length} matches. Refine your search to see more.
            </p>
          )}
        </>
      )}
    </div>
  )
}
