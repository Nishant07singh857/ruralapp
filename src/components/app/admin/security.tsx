'use client'

// Admin security panel (180-day Partition D): MFA (TOTP) enrollment /
// step-up verify / disable + device list + revoke-all sessions.
// Integrator: mount in admin views; wire labels via useT with keys in
// parts/D/i18n-keys.json. Secret + recovery codes are shown once only.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { RowList, AgePill, safeArr, LoadMore } from './shared'
import { SectionCard } from '@/components/design/section-card'
import { RichRow } from '@/components/design/rich-row'
import { Timeline } from '@/components/design/timeline'
import { ProgressRing } from '@/components/design/progress-ring'
import { ShieldCheck, MonitorSmartphone } from 'lucide-react'
import { friendlyError } from '@/lib/friendly-error'
import { performLogout } from '@/lib/client-session'
import { fmtDateTime } from '@/components/app/common/format-date'

interface MfaStatus {
  enrolled: boolean
  pendingEnrollment: boolean
  required: boolean
  recoveryCodesRemaining: number
}
interface Device {
  id: string
  deviceType: string | null
  lastActiveAt: string
  revokedAt: string | null
  hasPushToken: boolean
}

export function AdminSecurity() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const [mfa, setMfa] = React.useState<MfaStatus | null>(null)
  const [devices, setDevices] = React.useState<Device[]>([])
  const [secret, setSecret] = React.useState<string | null>(null)
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([])
  const [code, setCode] = React.useState('')
  const [currentPassword, setCurrentPassword] = React.useState('')
  const [loadError, setLoadError] = React.useState(false)
  const [devicesError, setDevicesError] = React.useState(false)
  const [savedCodes, setSavedCodes] = React.useState(false)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [visible, setVisible] = React.useState(20)
  const busyRef = React.useRef<string | null>(null)
  const run = async (key: string, fn: () => Promise<void>) => {
    if (busyRef.current) return
    busyRef.current = key; setBusy(key)
    try { await fn() } finally { busyRef.current = null; setBusy(null) }
  }

  const load = React.useCallback(async () => {
    try {
      setMfa(await api.get<MfaStatus>('/auth/mfa'))
    } catch {
      setMfa(null); setLoadError(true)
    }
    try {
      const data = await api.get<{ devices: Device[] }>('/auth/sessions')
      setDevices(safeArr<Device>(data?.devices).filter((d) => d && d.id))
      setDevicesError(false)
    } catch {
      // Fetch fail != "koi device nahi" — purani list + saaf error.
      setDevicesError(true)
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  async function enroll() {
    if (busyRef.current) return
    // Enrollment step-up: server requires current-password re-auth
    // (or a fresh MFA claim) — a bare session cannot enroll.
    if (!currentPassword) {
      toast.error(t('auth.stepUp.required'))
      return
    }
    try {
      const data = await api.post<{ secretBase32: string }>('/auth/mfa/enroll', { currentPassword })
      setCurrentPassword('')
      setSecret(data.secretBase32)
      toast.success(t('admin4.security.addThisSecretToYourAuthenticator'))
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('admin4.security.enrollmentFailed')))
    }
  }

  async function verify() {
    if (busyRef.current) return
    try {
      const data = await api.post<{ recoveryCodes?: string[] }>('/auth/mfa/verify', { code })
      if (data.recoveryCodes) setRecoveryCodes(data.recoveryCodes)
      setSecret(null)
      setCode('')
      toast.success(t('admin4.security.mfaVerified'))
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('abha.statusFailed')))
    }
  }

  async function disable() {
    if (busyRef.current) return
    if (!await confirm(t('admin4.security.mfaDisabled'), { destructive: true })) return
    try {
      await api.post('/auth/mfa/disable', { code })
      setCode('')
      toast.success(t('admin4.security.mfaDisabled'))
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('admin4.security.disableFailedValidCodeRequired')))
    }
  }

  async function revokeAll() {
    if (busyRef.current) return
    if (!await confirm(t('admin.security.revokeAll'), { destructive: true })) return
    try {
      await api.post('/auth/sessions/revoke-all')
      toast.success(t('admin4.security.allSessionsRevokedLogInAgain'))
      // This device is revoked too: wipe local session/PHI traces and
      // drop to the login screen instead of leaving a dead session UI.
      await performLogout()
    } catch (e) {
      toast.error(friendlyError(e, t('admin4.security.revokeFailed')))
    }
  }

  async function revokeDevice(id: string) {
    if (busyRef.current) return
    if (!await confirm(t('admin.security.revokeDevice'), { destructive: true })) return
    busyRef.current = id; setBusy(id)
    try {
      const res = await fetch(`/api/v1/auth/sessions/${id}`, { method: 'DELETE', credentials: 'include' })
      if (!res.ok) throw new Error(String(res.status))
      await load()
    } catch {
      toast.error(t('admin4.security.deviceRevokeFailed'))
    } finally { busyRef.current = null; setBusy(null) }
  }

  return (
    <div className="space-y-5 text-sw-ink">
      {confirmDialog}
      <SectionCard
        eyebrow={t('admin4.security.eyebrow')}
        title={t('admin.security.mfaTitle')}
        action={(
          <ProgressRing
            value={mfa?.enrolled ? 100 : mfa?.pendingEnrollment ? 50 : 0}
            size={64}
            stroke={8}
            tone={mfa?.enrolled ? 'forest' : 'olive'}
            label={mfa?.enrolled ? '✓' : mfa?.pendingEnrollment ? '50%' : '0%'}
          />
        )}
      >
        <div className="space-y-4">
          {loadError ? (
            <p role="alert" className="rounded-card bg-destructive/10 p-4 text-base font-bold text-destructive">
              {t('common.error')} <button type="button" className="inline-flex min-h-12 items-center px-2 underline" onClick={() => { setLoadError(false); void load() }}>{t('common.retry')}</button>
            </p>
          ) : null}
          <Timeline
            orientation="horizontal"
            steps={[
              { label: t('admin6.security.stepPassword'), state: mfa?.enrolled || secret ? 'done' : 'current' },
              { label: t('admin6.security.stepEnroll'), state: mfa?.enrolled ? 'done' : secret ? 'current' : 'todo' },
              { label: t('admin6.security.stepVerify'), state: mfa?.enrolled ? 'done' : secret ? 'current' : 'todo' },
              { label: t('admin6.security.stepRecovery'), state: mfa?.enrolled ? 'current' : 'todo' },
            ]}
          />
          <div className="flex flex-wrap gap-2">
            <Badge>{mfa?.enrolled ? t('admin.security.mfaEnabled') : mfa?.pendingEnrollment ? t('admin.security.mfaPending') : t('admin.security.mfaNotEnabled')}</Badge>
            <Badge variant="outline">{mfa?.required ? t('admin.security.mfaRequired') : t('admin.security.mfaNotRequired')}</Badge>
            {mfa?.enrolled ? (
              <Badge variant="outline">{t('admin4.security.recoveryLeft', { n: mfa.recoveryCodesRemaining })}</Badge>
            ) : null}
          </div>
          {secret ? (
            <p className="break-all rounded-card bg-sw-forest p-4 font-mono text-base text-sw-lime">
              {t('admin4.security.secretOnce')} {secret}
              <button type="button" className="ms-3 inline-flex min-h-12 items-center rounded-full bg-sw-lime px-4 py-1 font-sans font-bold text-sw-forest"
                onClick={() => { void navigator.clipboard?.writeText(secret); toast.success(t('adm.createId.copied')) }}>
                {t('adm.createId.copy')}
              </button>
            </p>
          ) : null}
          {recoveryCodes.length > 0 ? (
            <div className="rounded-card bg-sw-forest p-4 font-mono text-base text-sw-lime">
              <p className="mb-1 font-sans font-medium">{t('admin.security.recoveryOnce')}</p>
              {recoveryCodes.map((c) => (
                <div key={c}>{c}</div>
              ))}
              <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-2 font-sans text-base">
                <input type="checkbox" checked={savedCodes} onChange={(e) => setSavedCodes(e.target.checked)} className="size-5" />
                {t('admin.security.recoveryOnce')}
              </label>
              <button type="button" disabled={!savedCodes} className="mt-2 inline-flex min-h-12 items-center rounded-full bg-sw-lime px-4 py-1 font-sans font-bold text-sw-forest disabled:opacity-50"
                onClick={() => setRecoveryCodes([])}>
                {t('common.close')}
              </button>
            </div>
          ) : null}
          {!mfa?.enrolled ? (
            <div className="space-y-2">
              <label htmlFor="mfa-current-password" className="block text-base font-bold text-sw-ink">
                {t('auth.stepUp.currentPassword')}
              </label>
              <Input
                id="mfa-current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="min-h-14 w-full max-w-sm rounded-full px-6"
              />
              <p className="text-base text-sw-muted">{t('auth.stepUp.required')}</p>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {!mfa?.enrolled ? <Button arrowChip onClick={() => void run('enroll', enroll)} disabled={busy !== null || !currentPassword} aria-busy={busy === 'enroll' || undefined} className="min-h-12">{t('admin.security.startEnrollment')}</Button> : null}
            <Input
              placeholder={t('admin.security.codePlaceholder')}
              aria-label={t('admin.security.codePlaceholder')}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              maxLength={6}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-44 shrink-0 text-center font-mono text-lg tracking-[0.3em]"
            />
            <Button variant="outline" onClick={() => void run('verify', verify)} disabled={busy !== null || code.length < 6} aria-busy={busy === 'verify' || undefined} className="min-h-12">{t('admin.security.verify')}</Button>
            {mfa?.enrolled ? (
              <Button variant="destructive" onClick={() => void run('disable', disable)} disabled={busy !== null || code.length < 6} aria-busy={busy === 'disable' || undefined} className="min-h-12">{t('admin.security.disableMfa')}</Button>
            ) : null}
          </div>
        </div>
      </SectionCard>

      <SectionCard eyebrow={t('admin6.security.devicesEyebrow')} title={t('admin4.security.devicesTitle')}>
        <div className="space-y-3">
          <p className="text-base text-sw-muted">{t('admin6.security.devicesNote', { n: devices.filter((d) => !d.revokedAt).length })}</p>
          <RowList label={t('admin4.security.devicesTitle')}>
            {devices.slice(0, visible).map((d) => (
              <RichRow
                key={d.id}
                icon={<MonitorSmartphone aria-hidden />}
                title={d.deviceType ?? t('admin.security.unknownDevice')}
                sub={t('admin4.security.lastActive', { date: fmtDateTime(d.lastActiveAt) })}
                right={(
                  <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    <AgePill iso={d.lastActiveAt} t={t} />
                    {d.revokedAt ? (
                      <Badge variant="destructive">{t('admin.security.revoked')}</Badge>
                    ) : (
                      <Button size="sm" variant="outline" className="min-h-12" disabled={busy !== null} aria-busy={busy === d.id || undefined} onClick={() => revokeDevice(d.id)}>{t('admin.security.revokeDevice')}</Button>
                    )}
                  </span>
                )}
              />
            ))}
          </RowList>
          <LoadMore shown={Math.min(visible, devices.length)} total={devices.length}
            label={t('common.viewAll')} onMore={() => setVisible((v) => v + 20)} />
          {devicesError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3">
              <p className="text-base font-semibold text-destructive">{t('common.error')}</p>
              <button type="button" onClick={() => void load()} className="min-h-12 rounded-full border border-input bg-sw-card px-5 text-base font-bold text-sw-forest outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                {t('common.retry')}
              </button>
            </div>
          ) : devices.length === 0 ? (
            <p className="flex min-h-12 items-center rounded-full bg-sw-sage px-4 text-base font-medium text-sw-forest">{t('admin.security.noDevices')}</p>
          ) : null}
          <Button variant="destructive" onClick={() => void run('revoke-all', revokeAll)} disabled={busy !== null} aria-busy={busy === 'revoke-all' || undefined} className="min-h-12">{t('admin.security.revokeAll')}</Button>
        </div>
      </SectionCard>
    </div>
  )
}
