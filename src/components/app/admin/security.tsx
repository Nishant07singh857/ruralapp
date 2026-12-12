'use client'

// Admin security panel (180-day Partition D): MFA (TOTP) enrollment /
// step-up verify / disable + device list + revoke-all sessions.
// Integrator: mount in admin views; wire labels via useT with keys in
// parts/D/i18n-keys.json. Secret + recovery codes are shown once only.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'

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
  const [mfa, setMfa] = React.useState<MfaStatus | null>(null)
  const [devices, setDevices] = React.useState<Device[]>([])
  const [secret, setSecret] = React.useState<string | null>(null)
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([])
  const [code, setCode] = React.useState('')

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
    try {
      const data = await api.post<{ secretBase32: string }>('/auth/mfa/enroll')
      setSecret(data.secretBase32)
      toast.success('Add this secret to your authenticator app, then verify a code')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Enrollment failed')
    }
  }

  async function verify() {
    try {
      const data = await api.post<{ recoveryCodes?: string[] }>('/auth/mfa/verify', { code })
      if (data.recoveryCodes) setRecoveryCodes(data.recoveryCodes)
      setSecret(null)
      setCode('')
      toast.success('MFA verified')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Verification failed')
    }
  }

  async function disable() {
    try {
      await api.post('/auth/mfa/disable', { code })
      setCode('')
      toast.success('MFA disabled')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Disable failed — valid code required')
    }
  }

  async function revokeAll() {
    try {
      await api.post('/auth/sessions/revoke-all')
      toast.success('All sessions revoked — log in again')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Revoke failed')
    }
  }

  async function revokeDevice(id: string) {
    try {
      await fetch(`/api/v1/auth/sessions/${id}`, { method: 'DELETE', credentials: 'include' })
      await load()
    } catch {
      toast.error('Device revoke failed')
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-4">
          <h2 className="text-lg font-semibold">Two-factor authentication (TOTP)</h2>
          <div className="flex gap-2">
            <Badge>{mfa?.enrolled ? 'MFA enabled' : mfa?.pendingEnrollment ? 'Enrollment pending' : 'MFA not enabled'}</Badge>
            <Badge variant="outline">{mfa?.required ? 'Required by policy' : 'Not yet required'}</Badge>
            {mfa?.enrolled ? (
              <Badge variant="outline">{mfa.recoveryCodesRemaining} recovery codes left</Badge>
            ) : null}
          </div>
          {secret ? (
            <p className="break-all rounded bg-muted p-3 font-mono text-sm">
              Secret (shown once): {secret}
            </p>
          ) : null}
          {recoveryCodes.length > 0 ? (
            <div className="rounded bg-muted p-3 font-mono text-sm">
              <p className="mb-1 font-sans font-medium">Recovery codes — save offline, shown once:</p>
              {recoveryCodes.map((c) => (
                <div key={c}>{c}</div>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {!mfa?.enrolled ? <Button onClick={enroll}>Start enrollment</Button> : null}
            <Input
              placeholder="6-digit code"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-40"
            />
            <Button variant="outline" onClick={verify} disabled={code.length < 6}>
              Verify
            </Button>
            {mfa?.enrolled ? (
              <Button variant="destructive" onClick={disable} disabled={code.length < 6}>
                Disable MFA
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4">
          <h2 className="text-lg font-semibold">Devices &amp; sessions</h2>
          {devices.map((d) => (
            <div key={d.id} className="flex items-center gap-2 rounded border p-3 text-sm">
              <span>{d.deviceType ?? 'Unknown device'}</span>
              <span className="text-muted-foreground">
                last active {new Date(d.lastActiveAt).toLocaleString()}
              </span>
              {d.revokedAt ? <Badge variant="destructive">Revoked</Badge> : null}
              {!d.revokedAt ? (
                <Button size="sm" variant="outline" className="ml-auto" onClick={() => revokeDevice(d.id)}>
                  Revoke device
                </Button>
              ) : null}
            </div>
          ))}
          {devices.length === 0 ? (
            <p className="text-sm text-muted-foreground">No registered devices.</p>
          ) : null}
          <Button variant="destructive" onClick={revokeAll}>
            Revoke all sessions (log out everywhere)
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
