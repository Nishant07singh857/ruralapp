'use client'

// Lab test catalog management — real APIs (GET/POST /labs/[id]/tests).
// Prices are entered in rupees and sent as integer paise.
// Presentation: catalogue ledger + one add-test form, pill everything.

import * as React from 'react'
import { Beaker, Loader2, Plus } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { Currency } from '@/components/app/common/states'
import { EmptyState, ErrorState, LoadingState } from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { api } from '@/lib/api-client'
import { fetchLabOrders } from './lab-api'
import { toast } from 'sonner'
import {
  Field, RefreshPill, cardClass, focusRing, heroClass, inputClass,
} from './lab-ui'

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
      if (!id) throw new Error(t('pro3.lab.labProfileMissing'))
      setLabId(id)
      const data = await api.get<{ items: LabTest[] }>(`/labs/${id}/tests?includeInactive=true`)
      setTests(data.items || [])
    } catch (e: any) {
      setError(e.message || t('pro3.lab.loadTestsError'))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const addTest = async () => {
    if (!labId) return
    const rupees = Number(form.priceRupees)
    if (!form.name.trim()) return toast.error(t('pro3.lab.testNameRequired'))
    if (!Number.isFinite(rupees) || rupees < 0) return toast.error(t('pro3.lab.validPrice'))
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
      toast.success(t('pro3.lab.testAdded'))
      setForm({ name: '', category: 'general', priceRupees: '', sampleType: '', reportTime: '', description: '', fastingRequired: false })
      await load()
    } catch (e: any) {
      toast.error(e.message || t('pro3.lab.addTestError'))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <LoadingState label={t('common.loading')} showLabel />
  if (error) {
    return (
      <ErrorState
        title={t('common.error')}
        description={error}
        action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
      />
    )
  }

  return (
    <div className="space-y-6 pb-8 text-sw-ink sm:space-y-8">
      {/* Catalogue hero */}
      <section className={heroClass}>
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <Eyebrow className="text-sw-forest">{t('pro3.lab.eyebrowCatalogue')}</Eyebrow>
            <h1 className="mt-2 text-[34px] font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-4xl">
              {t('lab.tests')}
            </h1>
            <p className="mt-3 max-w-2xl text-lg leading-relaxed text-sw-muted">
              {t('lab.testsSubtitle')}
            </p>
            <div className="mt-6">
              <RefreshPill label={t('common.refresh')} onClick={load} />
            </div>
          </div>
          <div className="w-full shrink-0 min-[600px]:w-auto min-[600px]:border-s min-[600px]:border-sw-olive/30 min-[600px]:ps-6">
            <p className="text-4xl font-bold tracking-tight text-sw-forest tabular-nums">
              {tests.length}
            </p>
            <p className="mt-1.5 text-[13px] font-bold uppercase tracking-[0.06em] text-sw-muted">
              {t('pro3.lab.testsListed')}
            </p>
          </div>
        </div>
      </section>

      {/* Add a test — the screen's one primary action */}
      <section className={cardClass} aria-labelledby="lab-add-test-title">
        <Eyebrow>{t('pro3.lab.eyebrowCatalogue')}</Eyebrow>
        <h2
          id="lab-add-test-title"
          className="mt-1.5 flex items-center gap-2 text-2xl font-bold tracking-tight text-sw-forest"
        >
          <Plus className="h-6 w-6 text-sw-olive" aria-hidden="true" />
          {t('lab.addTest')}
        </h2>
        <p className="mt-1 text-base text-sw-muted">{t('pro3.lab.addTestCaption')}</p>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field id="test-name" label={<>{t('lab.testName')} <span aria-hidden="true">*</span></>}>
            <input
              id="test-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={t('prov2.lab.testNamePlaceholder')}
              className={inputClass}
              required
            />
          </Field>
          <Field id="test-price" label={<>{t('lab.priceRupees')} <span aria-hidden="true">*</span></>}>
            <input
              id="test-price"
              inputMode="decimal"
              value={form.priceRupees}
              onChange={(e) => setForm({ ...form, priceRupees: e.target.value })}
              placeholder={t('prov2.lab.pricePlaceholder')}
              className={inputClass}
              required
            />
          </Field>
          <Field id="test-category" label={t('pro3.lab.category')}>
            <input
              id="test-category"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              placeholder={t('prov2.lab.categoryPlaceholder')}
              className={inputClass}
            />
          </Field>
          <Field id="test-sample" label={t('lab.sampleType')}>
            <input
              id="test-sample"
              value={form.sampleType}
              onChange={(e) => setForm({ ...form, sampleType: e.target.value })}
              placeholder={t('prov2.lab.samplePlaceholder')}
              className={inputClass}
            />
          </Field>
          <Field id="test-report-time" label={t('lab.reportTime')}>
            <input
              id="test-report-time"
              value={form.reportTime}
              onChange={(e) => setForm({ ...form, reportTime: e.target.value })}
              placeholder={t('prov2.lab.reportTimePlaceholder')}
              className={inputClass}
            />
          </Field>
          <div>
            <span className="mb-1.5 block text-base font-bold text-sw-forest" aria-hidden="true">
              &nbsp;
            </span>
            <label
              className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-full border px-5 text-base font-bold transition-[color,background-color,transform] motion-safe:active:scale-[0.98] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-sw-olive/50 ${
                form.fastingRequired
                  ? 'border-sw-forest bg-sw-forest text-sw-cream'
                  : 'border-sw-hairline bg-sw-card text-sw-forest hover:bg-sw-sage'
              }`}
            >
              <input
                type="checkbox"
                checked={form.fastingRequired}
                onChange={(e) => setForm({ ...form, fastingRequired: e.target.checked })}
                className="size-6 shrink-0 accent-sw-lime"
              />
              {t('lab.fastingRequired')}
            </label>
          </div>
          <Field
            id="test-description"
            label={`${t('pro3.lab.description')} (${t('common.optional')})`}
            className="sm:col-span-2 lg:col-span-3"
          >
            <input
              id="test-description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className={inputClass}
            />
          </Field>
        </div>

        <div className="mt-6">
          <ArrowButton onClick={addTest} disabled={saving} className="min-h-14 w-full justify-between ps-6 text-lg sm:w-auto">
            {saving && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
            {t('lab.addTest')}
          </ArrowButton>
        </div>
      </section>

      {/* Catalogue ledger */}
      {tests.length === 0 ? (
        <EmptyState
          icon={<Beaker />}
          title={t('lab.noTests')}
          description={t('pro3.lab.testsEmptyMsg')}
        />
      ) : (
        <section className={cardClass} aria-label={t('pro3.lab.yourTests')}>
          <h2 className="text-2xl font-bold tracking-tight text-sw-forest">
            {t('pro3.lab.yourTests')}
          </h2>
          <p className="mt-1 text-base text-sw-muted">
            {t('pro3.lab.testsListedCount', { count: tests.length })}
          </p>
          <ul className="mt-2 divide-y divide-sw-hairline">
            {tests.map((test) => (
              <li
                key={test.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4"
              >
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                  <Beaker className="h-6 w-6" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 basis-52">
                  <p className="flex flex-wrap items-center gap-2 text-lg font-bold leading-snug text-sw-forest">
                    {test.name}
                    {test.active ? (
                      <Sticker tone="sage">{t('pro3.lab.live')}</Sticker>
                    ) : (
                      <Sticker>{t('pro3.lab.inactive')}</Sticker>
                    )}
                  </p>
                  <p className="mt-0.5 text-base capitalize text-sw-muted">
                    {test.category}
                    {test.sampleType ? ` · ${test.sampleType}` : ''}
                    {test.reportTime ? ` · ${test.reportTime}` : ''}
                    {test.fastingRequired ? ` · ${t('lab.fastingRequired')}` : ''}
                  </p>
                  {test.description && (
                    <p className="mt-0.5 line-clamp-2 text-base leading-relaxed text-sw-muted">
                      {test.description}
                    </p>
                  )}
                </div>
                <p className="shrink-0 text-2xl font-bold tracking-tight text-sw-forest tabular-nums">
                  <Currency amount={test.price} />
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
