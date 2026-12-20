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
import { RowList, AgePill } from './shared'
import { SectionCard } from '@/components/design/section-card'
import { RichRow } from '@/components/design/rich-row'
import { Timeline } from '@/components/design/timeline'
import { ProgressRing } from '@/components/design/progress-ring'
import { ShieldCheck, MonitorSmartphone } from 'lucide-react'
import { friendlyError } from '@/lib/friendly-error'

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
  const [mfa, setMfa] = React.useState<MfaStatus | null>(null)
  const [devices, setDevices] = React.useState<Device[]>([])
  const [secret, setSecret] = React.useState<string | null>(null)
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([])
  const [code, setCode] = React.useState('')
  const [currentPassword, setCurrentPassword] = React.useState('')

  const load = React.useCallback(async () => {
    try {
      setMfa(await api.get<MfaStatus>('/auth/mfa'))
    } catch {
      setMfa(null)
    }
    try {
      const data = await api.get<{ devices: Device[] }>('/auth/sessions')
      setDevices(data.devices ?? [])
    } catch {
      setDevices([])
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  async function enroll() {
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
    try {
      await api.post('/auth/sessions/revoke-all')
      toast.success(t('admin4.security.allSessionsRevokedLogInAgain'))
    } catch (e) {
      toast.error(friendlyError(e, t('admin4.security.revokeFailed')))
    }
  }

  async function revokeDevice(id: string) {
    try {
      await fetch(`/api/v1/auth/sessions/${id}`, { method: 'DELETE', credentials: 'include' })
      await load()
    } catch {
      toast.error(t('admin4.security.deviceRevokeFailed'))
    }
  }

  return (
    <div className="space-y-5 text-sw-ink">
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
            </p>
          ) : null}
          {recoveryCodes.length > 0 ? (
            <div className="rounded-card bg-sw-forest p-4 font-mono text-base text-sw-lime">
              <p className="mb-1 font-sans font-medium">{t('admin.security.recoveryOnce')}</p>
              {recoveryCodes.map((c) => (
                <div key={c}>{c}</div>
              ))}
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
            {!mfa?.enrolled ? <Button arrowChip onClick={enroll} className="min-h-12">{t('admin.security.startEnrollment')}</Button> : null}
            <Input
              placeholder={t('admin.security.codePlaceholder')}
              aria-label={t('admin.security.codePlaceholder')}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-44 shrink-0 text-center font-mono text-lg tracking-[0.3em]"
            />
            <Button variant="outline" onClick={verify} disabled={code.length < 6} className="min-h-12">{t('admin.security.verify')}</Button>
            {mfa?.enrolled ? (
              <Button variant="destructive" onClick={disable} disabled={code.length < 6} className="min-h-12">{t('admin.security.disableMfa')}</Button>
            ) : null}
          </div>
        </div>
      </SectionCard>

      <SectionCard eyebrow={t('admin6.security.devicesEyebrow')} title={t('admin4.security.devicesTitle')}>
        <div className="space-y-3">
          <p className="text-base text-sw-muted">{t('admin6.security.devicesNote', { n: devices.filter((d) => !d.revokedAt).length })}</p>
          <RowList label={t('admin4.security.devicesTitle')}>
            {devices.map((d) => (
              <RichRow
                key={d.id}
                icon={<MonitorSmartphone aria-hidden />}
                title={d.deviceType ?? t('admin.security.unknownDevice')}
                sub={t('admin4.security.lastActive', { date: new Date(d.lastActiveAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) })}
                right={(
                  <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    <AgePill iso={d.lastActiveAt} t={t} />
                    {d.revokedAt ? (
                      <Badge variant="destructive">{t('admin.security.revoked')}</Badge>
                    ) : (
                      <Button size="sm" variant="outline" className="min-h-12" onClick={() => revokeDevice(d.id)}>{t('admin.security.revokeDevice')}</Button>
                    )}
                  </span>
                )}
              />
            ))}
          </RowList>
          {devices.length === 0 ? (
            <p className="flex min-h-12 items-center rounded-full bg-sw-sage px-4 text-base font-medium text-sw-forest">{t('admin.security.noDevices')}</p>
          ) : null}
          <Button variant="destructive" onClick={revokeAll} className="min-h-12">{t('admin.security.revokeAll')}</Button>
        </div>
      </SectionCard>
    </div>
  )
}
