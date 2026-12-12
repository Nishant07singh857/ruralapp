'use client'

// Patient-facing generic substitutes panel for the medicine detail view.
// Catalogue comparison only: same composition+strength+form options with
// MRP comparison. There is deliberately NO add-to-cart / swap action here —
// a substitution is never automatic; the pharmacist confirms it in the
// order flow (Schedule H/H1 also need a valid, verified prescription).
//
// Wiring (integrator): render <SubstitutesPanel medicineId={medicine.id} />
// in medicine-detail.tsx and add the proposed i18n keys
// (ruralapp-180d-parts/C/i18n-keys.json). Until keys land, Hindi fallbacks
// below keep the panel readable.

import * as React from 'react'
import { AlertTriangle, Pill } from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { SubstitutesResult } from '@/lib/generic-substitutes'

export function SubstitutesPanel({ medicineId }: { medicineId: string }) {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [result, setResult] = React.useState<SubstitutesResult | null>(null)
  const [failed, setFailed] = React.useState(false)

  // t() returns the key itself when untranslated; fall back to Hindi copy.
  const tt = React.useCallback(
    (key: string, fallback: string) => {
      const value = t(key)
      return value === key ? fallback : value
    },
    [t],
  )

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
  }, [medicineId])

  if (failed) return null
  if (!result) {
    return (
      <Card>
        <CardContent className="p-5 text-sm text-muted-foreground">
          {tt('med.substitutes.loading', 'Substitute विकल्प देखे जा रहे हैं…')}
        </CardContent>
      </Card>
    )
  }
  if (result.scheduleXBlocked) return null

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Pill className="h-4 w-4" aria-hidden />
          {tt('med.substitutes.title', 'एक ही composition वाली अन्य दवाएँ')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex items-start gap-2 rounded-md border border-border bg-secondary px-3 py-2 text-xs leading-relaxed text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{result.disclaimerHi}</span>
        </p>

        {result.insufficientCatalogueData ? (
          <p className="text-sm text-muted-foreground">
            {tt(
              'med.substitutes.insufficientData',
              'इस दवा की पूरी catalogue जानकारी नहीं है, इसलिए substitute विकल्प नहीं दिखाए जा रहे हैं। Pharmacist से पूछें।',
            )}
          </p>
        ) : result.substitutes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {tt(
              'med.substitutes.none',
              'एक ही composition, strength और form वाली कोई अन्य दवा catalogue में नहीं मिली।',
            )}
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {result.substitutes.map((option) => (
              <li
                key={option.medicine.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{option.medicine.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {[option.medicine.manufacturer, option.medicine.packSize]
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                    {option.medicine.mrpPaise !== null ? (
                      <span className="font-medium">
                        MRP {formatINR(option.medicine.mrpPaise)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">
                        {tt('med.substitutes.priceUnknown', 'कीमत उपलब्ध नहीं')}
                      </span>
                    )}
                    {option.priceComparison === 'COMPARABLE' &&
                    option.savingsPaise !== null &&
                    option.savingsPaise > 0 ? (
                      <Badge variant="secondary" className="text-[13px]">
                        {formatINR(option.savingsPaise)} (
                        {option.savingsPercent}%){' '}
                        {tt('med.substitutes.cheaperMrp', 'कम MRP')}
                      </Badge>
                    ) : null}
                    {option.priceComparison === 'DIFFERENT_PACK_SIZE' ? (
                      <span className="text-muted-foreground">
                        {tt('med.substitutes.differentPack', 'Pack size अलग है — कीमत-तुलना नहीं')}
                      </span>
                    ) : null}
                    {option.requiresPharmacistConfirmation ? (
                      <Badge
                        variant="outline"
                        className="border-destructive/40 bg-destructive/10 text-[13px] text-destructive"
                      >
                        {tt(
                          'med.substitutes.rxPharmacist',
                          'Prescription + pharmacist पुष्टि ज़रूरी',
                        )}
                      </Badge>
                    ) : null}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11 shrink-0"
                  onClick={() =>
                    setView('medicine-detail', { id: option.medicine.id })
                  }
                >
                  {tt('med.substitutes.view', 'देखें')}
                </Button>
              </li>
            ))}
          </ul>
        )}

        {result.relatedNotEquivalent.length > 0 ? (
          <div className="rounded-md bg-muted/40 px-3 py-2">
            <p className="text-xs font-medium">
              {tt(
                'med.substitutes.relatedTitle',
                'अलग strength/form — ये substitute नहीं हैं',
              )}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {tt(
                'med.substitutes.relatedNote',
                'Composition वही है लेकिन strength या form अलग है। यह आपके लिए ठीक है या नहीं, यह केवल doctor या pharmacist तय कर सकते हैं।',
              )}
            </p>
            <ul className="mt-2 space-y-1 text-sm">
              {result.relatedNotEquivalent.map((related) => (
                <li key={related.medicine.id}>
                  <button
                    type="button"
                    className="min-h-11 text-left font-medium text-primary hover:underline"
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
      </CardContent>
    </Card>
  )
}
