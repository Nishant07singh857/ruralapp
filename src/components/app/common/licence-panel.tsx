'use client'

// Licence details + verification status for pharmacy / doctor / lab profiles.
// Assumed API (Worker B; coordinator to reconcile):
//   GET   /licences/me?entityType=pharmacy|doctor|lab
//         -> { licence: { licenceNumber, licenceDocumentUrl, licenceExpiryDate,
//                          verificationStatus, rejectionReason } }
//   PATCH /licences/me { entityType, licenceNumber, licenceDocumentUrl, licenceExpiryDate }
// Parsing is defensive (flat or nested shapes); server errors are surfaced
// verbatim via toast — nothing is silently swallowed or faked as saved.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { useT } from '@/components/app/common/use-t'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { StatusBadge } from '@/components/app/common/states'
import { BadgeCheck, Loader2, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'

export type LicenceEntityType = 'pharmacy' | 'doctor' | 'lab'

interface Licence {
  licenceNumber: string | null
  licenceDocumentUrl: string | null
  licenceExpiryDate: string | null
  verificationStatus: string | null
  rejectionReason: string | null
}

function parseLicence(data: any): Licence {
  const src = data?.licence ?? data?.entity ?? data ?? {}
  return {
    licenceNumber: src.licenceNumber ?? src.licenseNumber ?? src.drugLicenseNumber ?? src.registrationNumber ?? null,
    licenceDocumentUrl: src.licenceDocumentUrl ?? src.documentUrl ?? null,
    licenceExpiryDate: src.licenceExpiryDate ?? src.validUntil ?? null,
    verificationStatus: src.verificationStatus ?? null,
    rejectionReason: src.rejectionReason ?? null,
  }
}

export function LicencePanel({ entityType }: { entityType: LicenceEntityType }) {
  const t = useT()
  const [licenceNumber, setLicenceNumber] = React.useState('')
  const [licenceDocumentUrl, setLicenceDocumentUrl] = React.useState('')
  const [licenceExpiryDate, setLicenceExpiryDate] = React.useState('')
  const [verificationStatus, setVerificationStatus] = React.useState<string | null>(null)
  const [rejectionReason, setRejectionReason] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  const apply = React.useCallback((lic: Licence) => {
    setLicenceNumber(lic.licenceNumber ?? '')
    setLicenceDocumentUrl(lic.licenceDocumentUrl ?? '')
    setLicenceExpiryDate(lic.licenceExpiryDate ? lic.licenceExpiryDate.slice(0, 10) : '')
    setVerificationStatus(lic.verificationStatus)
    setRejectionReason(lic.rejectionReason)
  }, [])

  React.useEffect(() => {
    let cancelled = false
    api.get<any>(`/licences/me?entityType=${entityType}`)
      .then((d) => { if (!cancelled) apply(parseLicence(d)) })
      .catch((e: any) => { if (!cancelled) setLoadError(friendlyError(e, t('lic.loadFailed'))) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [entityType])

  const verified = verificationStatus === 'APPROVED' || verificationStatus === 'VERIFIED'

  const save = async () => {
    if (!licenceNumber.trim()) {
      toast.error(`${t('lic.number')} *`)
      return
    }
    if (licenceDocumentUrl.trim() && !/^https?:\/\//i.test(licenceDocumentUrl.trim())) {
      toast.error(`${t('lic.documentUrl')}: https://…`)
      return
    }
    setSaving(true)
    try {
      const res = await api.patch<any>('/licences/me', {
        entityType,
        licenceNumber: licenceNumber.trim(),
        licenceDocumentUrl: licenceDocumentUrl.trim() || null,
        licenceExpiryDate: licenceExpiryDate || null,
      })
      apply(parseLicence(res))
      toast.success(t('lic.saved'))
    } catch (e: any) {
      toast.error(friendlyError(e, 'Could not save licence details'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="rounded-sheet border-border shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg font-semibold">
          <BadgeCheck className="h-5 w-5 shrink-0 text-sw-olive" />
          {t('lic.title')}
          {verificationStatus && (
            <StatusBadge status={verificationStatus} label={t(`lic.status.${verificationStatus}`)} />
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="flex items-center gap-2 text-base text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {t('common.loading')}
          </div>
        ) : (
          <>
            {!verified && (
              <div className="flex items-start gap-2 rounded-card border border-sw-hairline bg-sw-mint p-4 text-base text-sw-forest" role="alert">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{t(`lic.unverified.${entityType}`)}</span>
              </div>
            )}
            {verificationStatus === 'REJECTED' && rejectionReason && (
              <p className="text-base text-destructive">
                <span className="font-medium">{t('lic.rejectionReason')}:</span> {rejectionReason}
              </p>
            )}
            {loadError && <p className="text-sm text-muted-foreground">{t('lic.loadFailed')} ({loadError})</p>}
            <div className="grid gap-3 min-[600px]:grid-cols-2 min-[840px]:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor={`lic-number-${entityType}`}>{t('lic.number')} *</Label>
                <Input
                  id={`lic-number-${entityType}`}
                  value={licenceNumber}
                  onChange={(e) => setLicenceNumber(e.target.value)}
                  className="min-h-12 rounded-full px-4 text-base"
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`lic-doc-${entityType}`}>{t('lic.documentUrl')}</Label>
                <Input
                  id={`lic-doc-${entityType}`}
                  value={licenceDocumentUrl}
                  onChange={(e) => setLicenceDocumentUrl(e.target.value)}
                  placeholder="https://…"
                  inputMode="url"
                  className="min-h-12 rounded-full px-4 text-base"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`lic-expiry-${entityType}`}>{t('lic.expiry')}</Label>
                <Input
                  id={`lic-expiry-${entityType}`}
                  type="date"
                  min={new Date().toISOString().slice(0, 10)}
                  value={licenceExpiryDate}
                  onChange={(e) => setLicenceExpiryDate(e.target.value)}
                  className="min-h-12 rounded-full px-4 text-base"
                />
              </div>
            </div>
            {licenceDocumentUrl.trim() && /^https?:\/\//i.test(licenceDocumentUrl.trim()) && (
              <a
                href={licenceDocumentUrl.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 items-center text-base font-medium text-sw-olive hover:underline"
              >
                {t('lic.documentUrl')} ↗
              </a>
            )}
            <Button onClick={save} disabled={saving} className="min-h-12 rounded-full px-6">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {t('lic.save')}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
