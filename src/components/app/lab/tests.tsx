'use client'

// Lab test catalog management — real APIs (GET/POST /labs/[id]/tests).
// Prices are entered in rupees and sent as integer paise.

import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Beaker, Plus, RefreshCw, Loader2 } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmptyState, LoadingState, ErrorState, Currency } from '@/components/app/common/states'
import { api } from '@/lib/api-client'
import { fetchLabOrders } from './lab-api'
import { toast } from 'sonner'

interface LabTest {
  id: string
  name: string
  category: string
  description: string | null
  price: number // paise
  fastingRequired: boolean
  reportTime: string | null
  sampleType: string | null
  active: boolean
}

export function LabTests() {
  const t = useT()
  const [labId, setLabId] = React.useState<string | null>(null)
  const [tests, setTests] = React.useState<LabTest[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [form, setForm] = React.useState({
    name: '', category: 'general', priceRupees: '', sampleType: '', reportTime: '',
    description: '', fastingRequired: false,
  })

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // Lab id comes from the server-scoped orders payload (own lab only).
      const orders = await fetchLabOrders()
      const id = orders.lab?.id
      if (!id) throw new Error('Lab profile not found for this account')
      setLabId(id)
      const data = await api.get<{ items: LabTest[] }>(`/labs/${id}/tests?includeInactive=true`)
      setTests(data.items || [])
    } catch (e: any) {
      setError(e.message || 'Could not load tests')
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const addTest = async () => {
    if (!labId) return
    const rupees = Number(form.priceRupees)
    if (!form.name.trim()) return toast.error('Test ka naam likhen / Test name required')
    if (!Number.isFinite(rupees) || rupees < 0) return toast.error('Sahi keemat likhen / Enter a valid price')
    setSaving(true)
    try {
      await api.post(`/labs/${labId}/tests`, {
        name: form.name.trim(),
        category: form.category.trim() || 'general',
        pricePaise: Math.round(rupees * 100),
        sampleType: form.sampleType.trim() || null,
        reportTime: form.reportTime.trim() || null,
        description: form.description.trim() || null,
        fastingRequired: form.fastingRequired,
      })
      toast.success('Test jud gaya / Test added')
      setForm({ name: '', category: 'general', priceRupees: '', sampleType: '', reportTime: '', description: '', fastingRequired: false })
      await load()
    } catch (e: any) {
      toast.error(e.message || 'Could not add test')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-8">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Beaker className="h-5 w-5 text-primary" /> {t('lab.tests')}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Mareez ko yehi test aur keemat dikhegi. / Patients see exactly these tests and prices.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Plus className="h-4 w-4" /> Naya Test Joden / Add Test
          </CardTitle>
        </CardHeader>
        <CardContent className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="test-name">Test name *</Label>
            <Input id="test-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Complete Blood Count (CBC)" className="min-h-11" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="test-price">Keemat (₹) / Price *</Label>
            <Input id="test-price" inputMode="decimal" value={form.priceRupees} onChange={(e) => setForm({ ...form, priceRupees: e.target.value })} placeholder="350" className="min-h-11" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="test-category">Category</Label>
            <Input id="test-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="hematology" className="min-h-11" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="test-sample">{t('lab.sampleType')}</Label>
            <Input id="test-sample" value={form.sampleType} onChange={(e) => setForm({ ...form, sampleType: e.target.value })} placeholder="blood" className="min-h-11" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="test-report-time">{t('lab.reportTime')}</Label>
            <Input id="test-report-time" value={form.reportTime} onChange={(e) => setForm({ ...form, reportTime: e.target.value })} placeholder="24 hours" className="min-h-11" />
          </div>
          <label className="flex items-center gap-2 text-sm pt-6">
            <input
              type="checkbox"
              checked={form.fastingRequired}
              onChange={(e) => setForm({ ...form, fastingRequired: e.target.checked })}
              className="h-4 w-4"
            />
            {t('lab.fastingRequired')}
          </label>
          <div className="sm:col-span-2 lg:col-span-3">
            <Button onClick={addTest} disabled={saving} className="min-h-11">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <Plus className="h-4 w-4" /> Test Joden / Add
            </Button>
          </div>
        </CardContent>
      </Card>

      {tests.length === 0 ? (
        <EmptyState
          icon={Beaker}
          title={t('lab.noTests')}
          message="Upar se pehla test joden, tabhi mareez booking kar payega. / Add your first test above so patients can book."
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {tests.map((test) => (
            <Card key={test.id}>
              <CardContent className="p-4 space-y-1.5">
                <div className="font-semibold flex items-center gap-2 flex-wrap">
                  {test.name}
                  {!test.active && <Badge variant="outline" className="text-[13px]">Inactive</Badge>}
                </div>
                <div className="text-xs text-muted-foreground capitalize">
                  {test.category}
                  {test.sampleType ? ` • ${test.sampleType}` : ''}
                  {test.reportTime ? ` • ${test.reportTime}` : ''}
                  {test.fastingRequired ? ` • ${t('lab.fastingRequired')}` : ''}
                </div>
                {test.description && <p className="text-xs text-muted-foreground line-clamp-2">{test.description}</p>}
                <div className="font-semibold"><Currency amount={test.price} /></div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
