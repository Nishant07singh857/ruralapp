'use client'

// Patient ABHA panel (180-day partition A): link/unlink ABHA number +
// address, honest verification states, consent artefact list + revoke.
// Verification is PENDING until the ABDM gateway callback confirms it —
// the UI never claims otherwise, and says plainly when the gateway /
// database support is not configured yet.
// i18n keys: abha.* — see ~/workspace/ruralapp-180d-parts/A/i18n-keys.json
// (integrator merges into src/lib/i18n/{en,hi}.ts; until then translate()
// falls back to the key).
import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { fmtDate, tOr, useInFlightGuard } from './kit'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { ArrowButton } from '@/components/design/arrow-button'
import { LoadingState } from '@/components/design/states'
import { toast } from 'sonner'
import { ShieldCheck, ShieldAlert, Link2, Unlink, Loader2, FileCheck2 } from 'lucide-react'
import { friendlyError } from '@/lib/friendly-error'
import { useAppStore } from '@/store/app-store'

interface AbhaStatus {
  available: boolean
  linked: boolean
  gatewayConfigured: boolean
  encryptionConfigured: boolean
  abhaNumberMasked: string | null
  abhaAddress: string | null
  verificationStatus: 'PENDING' | 'VERIFIED' | 'FAILED' | null
  verifiedAt: string | null
  reason?: string
}

interface ConsentArtefact {
  id: string
  status: string
  usable: boolean
  purposeText: string
  hiTypes: string[]
  expiryAt: string
}

function AbhaHeader({ title, subtitle, alert = false }: {
  title: string
  subtitle?: string
  alert?: boolean
}) {
  return (
    <div className="flex items-start gap-4">
      <span
        className={`flex size-14 shrink-0 items-center justify-center rounded-full ${
          alert ? 'bg-sw-sage text-sw-forest' : 'bg-sw-lime text-sw-forest'
        }`}
      >
        {alert
          ? <ShieldAlert className="size-7" aria-hidden="true" />
          : <ShieldCheck className="size-7" aria-hidden="true" />}
      </span>
      <div className="min-w-0 space-y-1">
        <h2 className="text-2xl font-medium tracking-tight text-sw-forest">{title}</h2>
        {subtitle && (
          <p className="max-w-prose text-base leading-relaxed text-sw-muted">{subtitle}</p>
        )}
      </div>
    </div>
  )
}

export function AbhaPanel() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const guard = useInFlightGuard()
  const { confirm, confirmDialog } = useConfirm()
  const [status, setStatus] = React.useState<AbhaStatus | null>(null)
  const [consents, setConsents] = React.useState<ConsentArtefact[]>([])
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [number, setNumber] = React.useState('')
  const [address, setAddress] = React.useState('')
  const [consentsError, setConsentsError] = React.useState(false)
  // Load failure (network/server) is NOT "ABHA unavailable": keep
  // distinct so we never claim the feature is off on a blip.
  const [loadError, setLoadError] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await api.get<AbhaStatus>('/abha')
      setStatus(data)
      if (data.available && data.linked) {
        try {
          const c = await api.get<{ items: ConsentArtefact[] }>('/abha/consents')
          setConsents(c.items || [])
          setConsentsError(false)
        } catch {
          setConsentsError(true)
        }
      } else {
        setConsents([])
      }
    } catch (e) {
      setLoadError(friendlyError(e, t('abha.errorGeneric')))
    } finally {
      setLoading(false)
    }
    // t is a fresh closure per render; load only needs the endpoint.
  }, [])

  React.useEffect(() => { load() }, [load])

  const link = async () => {
    if (!number.trim() && !address.trim()) {
      toast.error(t('abha.linkEmptyError'))
      return
    }
    if (!guard.tryStart(String('link'))) return
    setBusy('link')
    try {
      await api.post('/abha/link', {
        ...(number.trim() ? { abhaNumber: number.trim() } : {}),
        ...(address.trim() ? { abhaAddress: address.trim() } : {}),
      })
      toast.success(t('abha.linkSuccess'))
      setNumber(''); setAddress('')
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('abha.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const unlink = async () => {
    if (!await confirm(t('abha.unlinkConfirm'), { destructive: true })) return
    if (!guard.tryStart(String('unlink'))) return
    setBusy('unlink')
    try {
      await api.del('/abha/link')
      toast.success(t('abha.unlinkSuccess'))
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('abha.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const verify = async () => {
    if (!guard.tryStart(String('verify'))) return
    setBusy('verify')
    try {
      await api.post('/abha/verify', {})
      toast.success(t('abha.verifyStarted'))
      await load()
    } catch (e) {
      // 503 ABDM_NOT_CONFIGURED / NOT_IMPLEMENTED lands here with an
      // honest server message — surface it as-is.
      toast.error(friendlyError(e, t('abha.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  const revokeConsent = async (id: string) => {
    if (!await confirm(tOr(t, 'abha.revokeConsentConfirm', 'Revoke this consent? The other party will lose access.'), { destructive: true })) return
    if (!guard.tryStart(String(`revoke-${id}`))) return
    setBusy(`revoke-${id}`)
    try {
      await api.post(`/abha/consents/${id}/revoke`, {})
      toast.success(t('abha.consentRevoked'))
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('abha.errorGeneric')))
    } finally {
      guard.end(); setBusy(null)
    }
  }

  if (loading) {
    return (
      <Card className="p-card p-rise">
      {confirmDialog}
        <CardContent className="px-5 sm:px-6">
          <LoadingState label={t('abha.loading')} rows={1} showLabel />
        </CardContent>
      </Card>
    )
  }

  if (loadError) {
    return (
      <Card className="p-card p-rise">
        <CardContent className="space-y-4 px-5 sm:px-6">
          <AbhaHeader title={t('abha.title')} alert />
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-4 text-base">
            <span className="min-w-0 flex-1">{loadError}</span>
            <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={load}>
              {t('common.retry')}
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (!status || !status.available) {
    return (
      <Card className="p-card p-rise">
        <CardContent className="space-y-4 px-5 sm:px-6">
          <AbhaHeader title={t('abha.title')} alert />
          <p className="max-w-prose text-base leading-relaxed text-sw-muted">
            {t('abha.unavailable')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-12 rounded-full px-5" onClick={() => setView('records')}>
              {t('nav.records')}
            </Button>
            <Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setView('support')}>
              {t('nav.support')}
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const verificationBadge = status.verificationStatus === 'VERIFIED'
    ? (
      <Badge variant="lime">
        <ShieldCheck aria-hidden="true" />
        {t('abha.statusVerified')}
      </Badge>
    )
    : status.verificationStatus === 'FAILED'
      ? (
        <Badge variant="outline" className="border-destructive/50 bg-destructive/10 text-destructive">
          <ShieldAlert aria-hidden="true" />
          {t('abha.statusFailed')}
        </Badge>
      )
      : <Badge variant="secondary">{t('abha.statusPending')}</Badge>

  return (
    <Card className="p-card p-rise">
      <CardContent className="space-y-6 px-5 sm:px-6">
        <AbhaHeader title={t('abha.title')} subtitle={t('abha.subtitle')} />

        {status.linked ? (
          <div className="space-y-4">
            <dl className="divide-y divide-sw-hairline rounded-card bg-sw-sage px-4">
              {status.abhaNumberMasked && (
                <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 py-2">
                  <dt className="text-sm font-medium text-sw-muted">{t('abha.maskedLabel')}</dt>
                  <dd className="font-mono text-base font-semibold text-sw-forest">
                    {status.abhaNumberMasked}
                  </dd>
                </div>
              )}
              {status.abhaAddress && (
                <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 py-2">
                  <dd className="font-mono text-base font-semibold break-all text-sw-forest">
                    {status.abhaAddress}
                  </dd>
                </div>
              )}
              <div className="flex min-h-14 items-center py-2">{verificationBadge}</div>
            </dl>
            <p className="max-w-prose text-base leading-relaxed text-sw-muted">
              {status.verificationStatus === 'VERIFIED'
                ? t('abha.verifiedNote')
                : status.verificationStatus === 'FAILED'
                  ? t('abha.failedNote')
                  : t('abha.pendingNote')}
            </p>
            {!status.gatewayConfigured && status.verificationStatus !== 'VERIFIED' && (
              <p id="abha-gateway-off" className="max-w-prose text-base leading-relaxed text-sw-muted">
                {t('abha.gatewayOffNote')}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {status.verificationStatus !== 'VERIFIED' && (
                // Gateway not configured = verification cannot run.
                // Disable with the visible reason above instead of
                // letting the tap fail with a 503 toast (P2 honesty).
                <ArrowButton
                  disabled={busy === 'verify' || !status.gatewayConfigured}
                  aria-describedby={!status.gatewayConfigured ? 'abha-gateway-off' : undefined}
                  onClick={verify}
                >
                  <span className="inline-flex items-center gap-2">
                    {busy === 'verify' && (
                      <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                    )}
                    {t('abha.verifyButton')}
                  </span>
                </ArrowButton>
              )}
              <Button size="sm" variant="outline" disabled={busy === 'unlink'} onClick={unlink}>
                <Unlink className="size-5" aria-hidden="true" /> {t('abha.unlinkButton')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            <p className="max-w-prose text-base leading-relaxed text-sw-muted">
              {t('abha.notLinked')}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="abha-number">{t('abha.numberLabel')}</Label>
                <Input
                  id="abha-number" inputMode="numeric" autoComplete="off"
                  placeholder={t('abha.numberPlaceholder')}
                  value={number} onChange={(e) => setNumber(e.target.value)}
                  maxLength={32}
                  className="font-mono"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="abha-address">{t('abha.addressLabel')}</Label>
                <Input
                  id="abha-address" autoComplete="off"
                  placeholder={t('abha.addressPlaceholder')}
                  value={address} onChange={(e) => setAddress(e.target.value)}
                  maxLength={96}
                  className="font-mono"
                />
              </div>
            </div>
            {!status.gatewayConfigured && (
              <p className="max-w-prose text-base leading-relaxed text-sw-muted">
                {t('abha.gatewayOffNote')}
              </p>
            )}
            <ArrowButton
              className="justify-between justify-self-start"
              disabled={busy === 'link'}
              onClick={link}
            >
              <span className="inline-flex items-center gap-2">
                {busy === 'link'
                  ? <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                  : <Link2 className="size-5" aria-hidden="true" />}
                {t('abha.linkButton')}
              </span>
            </ArrowButton>
          </div>
        )}

        {status.linked && (
          <div className="space-y-3 border-t border-sw-hairline pt-5">
            <h3 className="flex items-center gap-3 text-lg font-semibold text-sw-forest">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
                <FileCheck2 className="size-5" aria-hidden="true" />
              </span>
              {t('abha.consentsTitle')}
            </h3>
            {consentsError ? (
              <div className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-4 text-base" role="alert">
                <span className="min-w-0 flex-1">{t('pat.granteesFailed')}</span>
                <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={load}>
                  {t('common.retry')}
                </Button>
              </div>
            ) : consents.length === 0 ? (
              <p className="text-base leading-relaxed text-sw-muted">{t('abha.consentsEmpty')}</p>
            ) : (
              <ul className="divide-y divide-sw-hairline">
                {consents.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
                    <div className="min-w-0 flex-1 basis-64 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 text-base font-medium text-sw-forest">
                        {c.purposeText}
                        <Badge variant="secondary">
                          {t(`abha.consentStatus.${c.status}`)}
                        </Badge>
                      </p>
                      <p className="text-base leading-relaxed text-sw-muted">
                        {c.hiTypes.join(', ')} · {t('abha.consentExpiry')}: {fmtDate(c.expiryAt)}
                      </p>
                    </div>
                    {c.usable && (
                      <Button
                        size="sm" variant="outline"
                        disabled={busy === `revoke-${c.id}`}
                        onClick={() => revokeConsent(c.id)}
                        className="border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        <ShieldAlert className="size-5" aria-hidden="true" />
                        {t('abha.consentRevoke')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
