'use client'

// Lab test catalog management — real APIs (GET/POST /labs/[id]/tests).
// Prices are entered in rupees and sent as integer paise.
// Presentation: catalogue ledger + one add-test form, pill everything.

import * as React from 'react'
import { Beaker, Clock, Loader2, Plus, Search, UtensilsCrossed } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { Currency } from '@/components/app/common/states'
import { ErrorState, LoadingState } from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { api } from '@/lib/api-client'
import { fetchLabOrders } from './lab-api'
import { toast } from 'sonner'
import {
  Field, RefreshPill, cardClass, heroClass, inputClass, pillOutlineClass,
} from './lab-ui'
import { RichRow } from '@/components/design/rich-row'
import { EmptyArt } from '@/components/design/empty-art'
import { friendlyError } from '@/lib/friendly-error'
import { parsePositiveRupees } from '@/components/app/common/validate'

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
  const [query, setQuery] = React.useState('')
  const [category, setCategory] = React.useState('all')
  const [form, setForm] = React.useState({
    name: '', category: 'general', priceRupees: '', sampleType: '', reportTime: '',
    description: '', fastingRequired: false,
  })

  const load = React.useCallback(async (initial = false) => {
    if (initial) setLoading(true)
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
      setError(friendlyError(e, t('pro3.lab.loadTestsError')))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load(true) }, [load])

  const [formError, setFormError] = React.useState<string | null>(null)
  const addTest = async () => {
    if (!labId) return
    // Khaali price = ₹0 test ban jata tha (Number('')===0) — ab blank invalid hai.
    const rupees = parsePositiveRupees(form.priceRupees, 100_000)
    if (!form.name.trim()) { setFormError(t('pro3.lab.testNameRequired')); document.getElementById('test-name')?.focus(); return }
    if (rupees == null) { setFormError(t('pro3.lab.validPrice')); document.getElementById('test-price')?.focus(); return }
    if (tests.some((x) => x.active && x.name.trim().toLowerCase() === form.name.trim().toLowerCase())) {
      setFormError(t('pro3.lab.testNameRequired')); toast.error(t('common.error')); return
    }
    setFormError(null)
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
      toast.error(friendlyError(e, t('pro3.lab.addTestError')))
    } finally {
      setSaving(false)
    }
  }

  const toggleTest = async (test: LabTest) => {
    if (!labId) return
    if (test.active && !window.confirm(`${test.name} — ${t('pro3.lab.inactive')}?`)) return
    try {
      await api.patch(`/labs/${labId}/tests`, { testId: test.id, active: !test.active })
      await load()
    } catch (e: any) { toast.error(friendlyError(e, t('common.error'))) }
  }
  const editPrice = async (test: LabTest) => {
    if (!labId) return
    const input = window.prompt(t('lab.priceRupees'), String(test.price / 100))
    if (input == null) return
    const rupees = parsePositiveRupees(input, 100_000)
    if (rupees == null) { toast.error(t('pro3.lab.validPrice')); return }
    try {
      await api.patch(`/labs/${labId}/tests`, { testId: test.id, pricePaise: Math.round(rupees * 100) })
      await load()
    } catch (e: any) { toast.error(friendlyError(e, t('common.error'))) }
  }
  const categories = Array.from(new Set(tests.map((x) => x.category).filter(Boolean))).sort()
  const visibleTests = tests.filter((x) =>
    (category === 'all' || x.category === category) &&
    (!query.trim() || `${x.name} ${x.category} ${x.sampleType || ''}`.toLowerCase().includes(query.trim().toLowerCase())),
  )
  const activeCount = tests.filter((x) => x.active).length

  if (loading) return <LoadingState label={t('common.loading')} showLabel />
  if (error) {
    return (
      <ErrorState
        title={t('common.error')}
        description={error}
        action={<ArrowButton onClick={() => void load()}>{t('common.retry')}</ArrowButton>}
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
            <h1 className="mt-1.5 break-words text-[1.75rem] font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest dark:text-sw-cream sm:text-[2rem]">
              {t('lab.tests')}
            </h1>
            <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-muted">
              {t('lab.testsSubtitle')}
            </p>
            <div className="mt-4">
              <RefreshPill label={t('common.refresh')} onClick={() => void load()} />
            </div>
          </div>
          <div className="w-full shrink-0 min-[600px]:w-auto min-[600px]:border-s min-[600px]:border-sw-olive/30 min-[600px]:ps-6">
            <p className="text-4xl font-bold tracking-tight text-sw-forest tabular-nums">
              {tests.length}
            </p>
            <p className="mt-1.5 text-sm font-bold text-sw-muted">
              {t('pro3.lab.testsListed')} · {t('pro3.lab.live')} {activeCount} · {t('pro3.lab.inactive')} {tests.length - activeCount}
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
                  : 'border-input bg-sw-card text-sw-forest hover:bg-sw-sage'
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

        {(form.name.trim() || form.priceRupees) ? (
          <div className="mt-6 rounded-card border border-sw-hairline bg-sw-mint p-5" aria-label={t('v6.lab.testPreview')}>
            <p className="text-sm font-extrabold text-sw-forest">✦ {t('v6.lab.testPreview')}</p>
            <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words text-xl font-extrabold text-sw-forest">{form.name.trim() || t('lab.testName')}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-base capitalize text-sw-muted">
                  <span>{form.category || 'general'}{form.sampleType ? ` · ${form.sampleType}` : ''}</span>
                  {form.reportTime ? (
                    <span className="inline-flex items-center gap-1 normal-case"><Clock className="h-4 w-4 text-sw-olive" aria-hidden="true" />{form.reportTime}</span>
                  ) : null}
                  {form.fastingRequired ? (
                    <span className="inline-flex items-center gap-1 normal-case"><UtensilsCrossed className="h-4 w-4 text-sw-olive" aria-hidden="true" />{t('lab.fastingRequired')}</span>
                  ) : null}
                </p>
                {form.description ? <p className="mt-1 text-base leading-relaxed text-sw-muted">{form.description}</p> : null}
              </div>
              <p className="shrink-0 text-[28px] font-extrabold leading-none tabular-nums text-sw-forest">
                {Number.isFinite(Number(form.priceRupees)) && form.priceRupees
                  ? <Currency amount={Math.round(Number(form.priceRupees) * 100)} />
                  : '—'}
              </p>
            </div>
          </div>
        ) : null}

        {formError ? <p role="alert" className="mt-4 text-base font-bold text-destructive">{formError}</p> : null}
        <div className="mt-6">
          <ArrowButton onClick={addTest} disabled={saving} className="min-h-14 w-full justify-between ps-6 text-lg sm:w-auto">
            {saving && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
            {t('lab.addTest')}
          </ArrowButton>
        </div>
      </section>


      {tests.length === 0 ? (
        <EmptyArt kind="doc" title={t('lab.noTests')} sub={t('pro3.lab.testsEmptyMsg')} />
      ) : (
        <section className={cardClass} aria-label={t('pro3.lab.yourTests')}>
          <h2 className="text-2xl font-semibold tracking-tight text-sw-forest">
            {t('pro3.lab.yourTests')}
          </h2>
          <p className="mt-1 text-base text-sw-muted">
            {t('pro3.lab.testsListedCount', { count: visibleTests.length })}
          </p>
          <div className="relative mt-4">
            <Search className="pointer-events-none absolute start-5 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('v6.lab.searchTests')}
              aria-label={t('v6.lab.searchTests')}
              className={`${inputClass} ps-12`}
            />
          </div>
          {categories.length > 1 ? (
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t('pro3.lab.category')}>
              {[{ value: 'all', label: t('appt.all'), badge: tests.length },
                ...categories.map((c) => ({ value: c, label: c, badge: tests.filter((x) => x.category === c).length }))].map((o) => (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={category === o.value}
                  onClick={() => setCategory(o.value)}
                  className={`inline-flex min-h-12 max-w-full items-center gap-2 rounded-full border px-4 text-base font-bold motion-safe:transition-colors motion-safe:duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${category === o.value ? 'border-transparent bg-sw-forest text-sw-cream' : 'border-sw-hairline bg-sw-card text-sw-forest hover:bg-sw-sage'}`}
                >
                  <span className="min-w-0 break-words">{o.label}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-sm font-bold tabular-nums ${category === o.value ? 'bg-sw-lime text-sw-forest' : 'bg-sw-mint text-sw-forest'}`}>{o.badge}</span>
                </button>
              ))}
            </div>
          ) : null}
          {visibleTests.length === 0 ? (
            <div className="mt-4">
              <EmptyArt
                kind="search"
                title={t('v6.lab.noTestMatch')}
                sub={t('v6.lab.noTestMatchSub')}
                action={
                  <button type="button" onClick={() => { setQuery(''); setCategory('all') }} className={pillOutlineClass}>
                    {t('v6.doc.common.clearSearch')}
                  </button>
                }
              />
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              {visibleTests.map((test) => (
                <RichRow
                  key={test.id}
                  icon={<Beaker className="size-5" aria-hidden="true" />}
                  title={test.name}
                  sub={[test.category, test.sampleType, test.reportTime, test.fastingRequired ? t('lab.fastingRequired') : null, test.description].filter(Boolean).join(' · ')}
                  status={test.active ? t('pro3.lab.live') : t('pro3.lab.inactive')}
                  statusTone={test.active ? 'ok' : 'muted'}
                  right={(
                    <span className="flex flex-wrap items-center justify-end gap-2">
                      <span className="text-xl font-extrabold tabular-nums text-sw-forest"><Currency amount={test.price} /></span>
                      <button type="button" onClick={() => void editPrice(test)} className={pillOutlineClass}>{t('common.edit')}</button>
                      <button type="button" onClick={() => void toggleTest(test)} className={pillOutlineClass}>
                        {test.active ? t('pro3.lab.inactive') : t('pro3.lab.live')}
                      </button>
                    </span>
                  )}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
