'use client'

import * as React from 'react'
import { Fingerprint, KeyRound, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api-client'
import { NumberPad, speakLine } from '@/components/app/auth/number-pad'

// Own-device quick unlock + secondary Google login, shown under the OTP
// form. Everything is server-gated and honest: PIN/biometric only work
// with the device refresh cookie (set at OTP login), Google only when the
// server reports it configured. Errors are spoken simply.
function b64urlToBuffer(value: string): ArrayBuffer {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

function bufferToB64url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  bytes.forEach((b) => { binary += String.fromCharCode(b) })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function UnlockOptions({
  lang,
  onDone,
  labels,
}: {
  lang: string
  onDone: (session: any) => void
  labels: { pinUnlock: string; pinEnter: string; biometric: string; google: string }
}) {
  const [showPin, setShowPin] = React.useState(false)
  const [pin, setPin] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [googleClientId, setGoogleClientId] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    api
      .get<{ available: boolean; clientId: string | null }>('/auth/google')
      .then((res) => { if (!cancelled && res.available) setGoogleClientId(res.clientId) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  const fail = (err: any, fallback: string) => {
    const msg = err?.message || fallback
    setError(msg)
    speakLine(msg, lang)
  }

  const verifyPin = async () => {
    if (pin.length < 4 || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.post<{ session: any }>('/auth/pin', { action: 'verify', pin })
      onDone(res.session)
    } catch (err: any) {
      setPin('')
      fail(err, labels.pinEnter)
    } finally {
      setBusy(false)
    }
  }

  const biometric = async () => {
    if (busy) return
    if (typeof window === 'undefined' || !('PublicKeyCredential' in window)) {
      fail(null, labels.biometric)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { options } = await api.post<{ options: any }>('/auth/unlock-webauthn', { action: 'auth-options' })
      const credential = (await navigator.credentials.get({
        publicKey: {
          challenge: b64urlToBuffer(options.challenge),
          rpId: options.rpId,
          timeout: options.timeout,
          userVerification: options.userVerification,
          allowCredentials: (options.allowCredentials ?? []).map((c: any) => ({
            type: 'public-key' as const,
            id: b64urlToBuffer(c.id),
          })),
        },
      })) as PublicKeyCredential | null
      if (!credential) throw new Error(labels.biometric)
      const response = credential.response as AuthenticatorAssertionResponse
      const res = await api.post<{ session: any }>('/auth/unlock-webauthn', {
        action: 'auth-verify',
        credentialId: bufferToB64url(credential.rawId),
        clientDataJSON: bufferToB64url(response.clientDataJSON),
        authenticatorData: bufferToB64url(response.authenticatorData),
        signature: bufferToB64url(response.signature),
      })
      onDone(res.session)
    } catch (err: any) {
      fail(err, labels.biometric)
    } finally {
      setBusy(false)
    }
  }

  const google = async () => {
    if (!googleClientId || busy) return
    setBusy(true)
    setError(null)
    try {
      await new Promise<void>((resolve, reject) => {
        if ((window as any).google?.accounts?.id) return resolve()
        const script = document.createElement('script')
        script.src = 'https://accounts.google.com/gsi/client'
        script.async = true
        script.onload = () => resolve()
        script.onerror = () => reject(new Error(labels.google))
        document.head.appendChild(script)
      })
      const idToken = await new Promise<string>((resolve, reject) => {
        const googleId = (window as any).google.accounts.id
        googleId.initialize({
          client_id: googleClientId,
          callback: (response: any) => {
            if (response?.credential) resolve(response.credential)
            else reject(new Error(labels.google))
          },
        })
        googleId.prompt((notification: any) => {
          if (notification?.isNotDisplayed?.() || notification?.isSkippedMoment?.()) {
            reject(new Error(labels.google))
          }
        })
      })
      const res = await api.post<{ session: any }>('/auth/google', { idToken })
      onDone(res.session)
    } catch (err: any) {
      fail(err, labels.google)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      {error && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          {error}
        </div>
      )}
      {!showPin ? (
        <div className="grid grid-cols-1 gap-2">
          <Button type="button" variant="outline" className="h-14 text-base" onClick={() => { setShowPin(true); speakLine(labels.pinEnter, lang) }}>
            <KeyRound className="mr-2 h-5 w-5" /> {labels.pinUnlock}
          </Button>
          <Button type="button" variant="outline" className="h-14 text-base" disabled={busy} onClick={() => void biometric()}>
            {busy ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Fingerprint className="mr-2 h-5 w-5" />}
            {labels.biometric}
          </Button>
          {googleClientId && (
            <Button type="button" variant="outline" className="h-14 text-base" disabled={busy} onClick={() => void google()}>
              {labels.google}
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-center text-lg font-semibold" aria-live="polite">
            {labels.pinEnter} {'•'.repeat(pin.length)}
          </p>
          <NumberPad value={pin} onChange={setPin} maxLength={6} lang={lang} speakDigits={false} />
          <Button type="button" className="h-14 w-full text-base" disabled={busy || pin.length < 4} onClick={() => void verifyPin()}>
            {busy ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : null}
            {labels.pinUnlock}
          </Button>
        </div>
      )}
    </div>
  )
}
