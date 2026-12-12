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
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { ShieldCheck, ShieldAlert, Link2, Unlink, Loader2, FileCheck2 } from 'lucide-react'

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

export function AbhaPanel() {
  const t = useT()
  const [status, setStatus] = React.useState<AbhaStatus | null>(null)
  const [consents, setConsents] = React.useState<ConsentArtefact[]>([])
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [number, setNumber] = React.useState('')
  const [address, setAddress] = React.useState('')

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const data = await api.get<AbhaStatus>('/abha')
      setStatus(data)
      if (data.available && data.linked) {
        const c = await api.get<{ items: ConsentArtefact[] }>('/abha/consents')
          .catch(() => ({ items: [] as ConsentArtefact[] }))
        setConsents(c.items || [])
      } else {
        setConsents([])
      }
    } catch (e: any) {
      toast.error(e.message || t('abha.errorGeneric'))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const link = async () => {
    if (!number.trim() && !address.trim()) {
      toast.error(t('abha.linkEmptyError'))
      return
    }
    setBusy('link')
    try {
      await api.post('/abha/link', {
        ...(number.trim() ? { abhaNumber: number.trim() } : {}),
        ...(address.trim() ? { abhaAddress: address.trim() } : {}),
      })
      toast.success(t('abha.linkSuccess'))
      setNumber(''); setAddress('')
      await load()
    } catch (e: any) {
      toast.error(e.message || t('abha.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  const unlink = async () => {
    if (!window.confirm(t('abha.unlinkConfirm'))) return
    setBusy('unlink')
    try {
      await api.del('/abha/link')
      toast.success(t('abha.unlinkSuccess'))
      await load()
    } catch (e: any) {
      toast.error(e.message || t('abha.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  const verify = async () => {
    setBusy('verify')
    try {
      await api.post('/abha/verify', {})
      toast.success(t('abha.verifyStarted'))
      await load()
    } catch (e: any) {
      // 503 ABDM_NOT_CONFIGURED / NOT_IMPLEMENTED lands here with an
      // honest server message — surface it as-is.
      toast.error(e.message || t('abha.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  const revokeConsent = async (id: string) => {
    setBusy(`revoke-${id}`)
    try {
      await api.post(`/abha/consents/${id}/revoke`, {})
      toast.success(t('abha.consentRevoked'))
      await load()
    } catch (e: any) {
      toast.error(e.message || t('abha.errorGeneric'))
    } finally {
      setBusy(null)
    }
  }

  if (loading) {
    return (
      <Card><CardContent className="p-4 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {t('abha.loading')}
      </CardContent></Card>
    )
  }

  if (!status || !status.available) {
    return (
      <Card><CardContent className="p-4 space-y-1">
        <h2 className="text-base font-semibold flex items-center gap-2">
          <ShieldAlert className="h-4 w-4" /> {t('abha.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('abha.unavailable')}</p>
      </CardContent></Card>
    )
  }

  const verificationBadge = status.verificationStatus === 'VERIFIED'
    ? <Badge>{t('abha.statusVerified')}</Badge>
    : status.verificationStatus === 'FAILED'
      ? <Badge variant="destructive">{t('abha.statusFailed')}</Badge>
      : <Badge variant="secondary">{t('abha.statusPending')}</Badge>

  return (
    <Card>
      <CardContent className="p-4 space-y-4">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" /> {t('abha.title')}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">{t('abha.subtitle')}</p>
        </div>

        {status.linked ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {status.abhaNumberMasked && (
                <span>{t('abha.maskedLabel')}: <span className="font-mono">{status.abhaNumberMasked}</span></span>
              )}
              {status.abhaAddress && <span className="font-mono">{status.abhaAddress}</span>}
              {verificationBadge}
            </div>
            <p className="text-xs text-muted-foreground">
              {status.verificationStatus === 'VERIFIED'
                ? t('abha.verifiedNote')
                : status.verificationStatus === 'FAILED'
                  ? t('abha.failedNote')
                  : t('abha.pendingNote')}
            </p>
            {!status.gatewayConfigured && status.verificationStatus !== 'VERIFIED' && (
              <p className="text-xs text-muted-foreground">{t('abha.gatewayOffNote')}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {status.verificationStatus !== 'VERIFIED' && (
                <Button size="sm" disabled={busy === 'verify'} onClick={verify}>
                  {busy === 'verify' && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                  {t('abha.verifyButton')}
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={busy === 'unlink'} onClick={unlink}>
                <Unlink className="h-4 w-4 mr-1" /> {t('abha.unlinkButton')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">{t('abha.notLinked')}</p>
            <div className="grid gap-1.5">
              <Label htmlFor="abha-number">{t('abha.numberLabel')}</Label>
              <Input
                id="abha-number" inputMode="numeric" autoComplete="off"
                placeholder={t('abha.numberPlaceholder')}
                value={number} onChange={(e) => setNumber(e.target.value)}
                maxLength={32}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="abha-address">{t('abha.addressLabel')}</Label>
              <Input
                id="abha-address" autoComplete="off"
                placeholder={t('abha.addressPlaceholder')}
                value={address} onChange={(e) => setAddress(e.target.value)}
                maxLength={96}
              />
            </div>
            {!status.gatewayConfigured && (
              <p className="text-xs text-muted-foreground">{t('abha.gatewayOffNote')}</p>
            )}
            <Button size="sm" className="justify-self-start" disabled={busy === 'link'} onClick={link}>
              {busy === 'link'
                ? <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                : <Link2 className="h-4 w-4 mr-1" />}
              {t('abha.linkButton')}
            </Button>
          </div>
        )}

        {status.linked && (
          <div className="space-y-2 pt-2 border-t">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <FileCheck2 className="h-4 w-4" /> {t('abha.consentsTitle')}
            </h3>
            {consents.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('abha.consentsEmpty')}</p>
            ) : consents.map((c) => (
              <div key={c.id} className="flex items-start justify-between gap-3 text-sm">
                <div>
                  <p>{c.purposeText} <Badge variant="secondary" className="ml-1">{t(`abha.consentStatus.${c.status}`)}</Badge></p>
                  <p className="text-xs text-muted-foreground">
                    {c.hiTypes.join(', ')} · {t('abha.consentExpiry')}: {new Date(c.expiryAt).toLocaleDateString()}
                  </p>
                </div>
                {c.usable && (
                  <Button
                    size="sm" variant="outline"
                    disabled={busy === `revoke-${c.id}`}
                    onClick={() => revokeConsent(c.id)}
                  >
                    {t('abha.consentRevoke')}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
