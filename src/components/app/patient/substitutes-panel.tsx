'use client'

// Patient-facing generic substitutes panel for the medicine detail view.
// Catalogue comparison only: same composition+strength+form options with
// MRP comparison. There is deliberately NO add-to-cart / swap action here —
// a substitution is never automatic; the pharmacist confirms it in the
// order flow (Schedule H/H1 also need a valid, verified prescription).
//
// Rendered by medicine-detail.tsx; copy comes from med.substitutes.* keys.

import * as React from 'react'
import { AlertTriangle, Pill } from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { Button } from '@/components/ui/button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import type { SubstitutesResult } from '@/lib/generic-substitutes'
import { ShowMore, tOr } from './kit'

export function SubstitutesPanel({ medicineId }: { medicineId: string }) {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const setView = useAppStore((s) => s.setView)
  const [result, setResult] = React.useState<SubstitutesResult | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [attempt, setAttempt] = React.useState(0)
  const [showAll, setShowAll] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    setResult(null)
    setFailed(false)
    api
      .get<SubstitutesResult>(`/medicines/${medicineId}/substitutes`)
      .then((data) => {
        if (!cancelled) setResult(data)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [medicineId, attempt])

  if (failed) {
    return (
      <section className="rounded-card bg-sw-sage p-5 text-base text-sw-forest sm:p-6" role="alert">
        <p>{tOr(t, 'med.substitutes.loadFailed', 'Could not load generic substitutes.')}</p>
        <Button variant="outline" size="sm" className="mt-3 min-h-12 rounded-full px-5" onClick={() => setAttempt((a) => a + 1)}>
          {t('common.retry')}
        </Button>
      </section>
    )
  }
  if (!result) {
    return (
      <section className="rounded-card bg-sw-sage p-5 text-base text-sw-muted sm:p-6" role="status">
        {t('med.substitutes.loading')}
      </section>
    )
  }
  if (result.scheduleXBlocked) return null

  return (
    <section className="p-focal-mint p-rise p-5 text-sw-ink sm:p-6">
      <Eyebrow>{t('pat2.subs.eyebrow')}</Eyebrow>
      <h2 className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight text-sw-forest">
        <Pill className="h-7 w-7 shrink-0 text-sw-olive" aria-hidden />
        {t('med.substitutes.title')}
      </h2>

      <p className="mt-4 flex items-start gap-3 rounded-card bg-sw-card px-4 py-3 text-base leading-relaxed text-sw-forest">
        <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
        <span>{lang === 'hi' ? result.disclaimerHi : result.disclaimerEn}</span>
      </p>

      {result.insufficientCatalogueData ? (
        <p className="mt-4 text-base leading-relaxed text-sw-muted">
          {t('med.substitutes.insufficientData')}
        </p>
      ) : (result.substitutes || []).length === 0 ? (
        <p className="mt-4 text-base leading-relaxed text-sw-muted">
          {t('med.substitutes.none')}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {(showAll ? (result.substitutes || []) : (result.substitutes || []).slice(0, 5)).map((option) => (
            <li
              key={option.medicine.id}
              className="flex flex-wrap items-center justify-between gap-3 p-card p-4"
            >
              <div className="min-w-0 flex-1">
                <p className="break-words text-lg font-semibold text-sw-forest">{option.medicine.name}</p>
                <p className="mt-0.5 text-base text-sw-muted">
                  {[option.medicine.manufacturer, option.medicine.packSize]
                    .filter(Boolean)
                    .join(' • ')}
                </p>
                <p className="mt-2 flex flex-wrap items-center gap-2 text-base">
                  {option.medicine.mrpPaise !== null ? (
                    <span className="text-lg font-semibold text-sw-forest">
                      {t('pat2.common.mrp')} {formatINR(option.medicine.mrpPaise)}
                    </span>
                  ) : (
                    <span className="text-sw-muted">
                      {t('med.substitutes.priceUnknown')}
                    </span>
                  )}
                  {option.priceComparison === 'COMPARABLE' &&
                  option.savingsPaise !== null &&
                  option.savingsPaise > 0 ? (
                    <Sticker tone="lime">
                      {formatINR(option.savingsPaise)} (
                      {option.savingsPercent}%){' '}
                      {t('med.substitutes.cheaperMrp')}
                    </Sticker>
                  ) : null}
                  {option.priceComparison === 'DIFFERENT_PACK_SIZE' ? (
                    <span className="text-sw-muted">
                      {t('med.substitutes.differentPack')}
                    </span>
                  ) : null}
                  {option.requiresPharmacistConfirmation ? (
                    <Sticker tone="sage">
                      {t('med.substitutes.rxPharmacist')}
                    </Sticker>
                  ) : null}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="min-h-12 shrink-0"
                onClick={() =>
                  setView('medicine-detail', { id: option.medicine.id })
                }
              >
                {t('med.substitutes.view')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ShowMore shown={showAll ? (result.substitutes || []).length : Math.min(5, (result.substitutes || []).length)}
        total={(result.substitutes || []).length} onMore={() => setShowAll(true)}
        label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(5, (result.substitutes || []).length)} of ${(result.substitutes || []).length}`, { shown: Math.min(5, (result.substitutes || []).length), total: (result.substitutes || []).length })} />

      {(result.relatedNotEquivalent || []).length > 0 ? (
        <div className="mt-4 rounded-card bg-sw-card px-4 py-4">
          <p className="text-lg font-semibold text-sw-forest">
            {t('med.substitutes.relatedTitle')}
          </p>
          <p className="mt-1 text-base leading-relaxed text-sw-muted">
            {t('med.substitutes.relatedNote')}
          </p>
          <ul className="mt-2">
            {(result.relatedNotEquivalent || []).map((related) => (
              <li key={related.medicine.id}>
                <button
                  type="button"
                  className="inline-flex min-h-12 items-center text-start text-base font-semibold text-sw-olive underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                  onClick={() =>
                    setView('medicine-detail', { id: related.medicine.id })
                  }
                >
                  {[related.medicine.name, related.medicine.strength, related.medicine.form]
                    .filter(Boolean)
                    .join(' ')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
