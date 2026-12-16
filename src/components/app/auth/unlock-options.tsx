'use client'

import * as React from 'react'
import { Fingerprint, KeyRound, Loader2 } from 'lucide-react'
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
  labels: { pinUnlock: string; pinEnter: string; biometric: string; google: string; googleSoon: string; or: string }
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
    <div className="space-y-4">
      {/* Dashed "or" divider (FemTech) */}
      <div className="flex items-center gap-4" aria-hidden>
        <span className="flex-1 border-t-[1.5px] border-dashed border-[#c9d4c0]" />
        <span className="text-base font-semibold text-sw-muted">{labels.or}</span>
        <span className="flex-1 border-t-[1.5px] border-dashed border-[#c9d4c0]" />
      </div>
      {error && (
        <div role="alert" className="rounded-3xl bg-white/85 px-4 py-3 text-base font-medium text-destructive">
          {error}
        </div>
      )}
      {!showPin ? (
        <div className="grid grid-cols-1 gap-2.5">
          {/* Google only. Real button when the server reports Google
              configured; otherwise design-space button, honestly
              disabled with a "coming soon" note — never fake login. */}
          {googleClientId ? (
            <button type="button" disabled={busy} onClick={() => void google()} className="pressable flex min-h-14 w-full items-center justify-center gap-3 rounded-full border border-sw-hairline bg-white px-6 text-base font-extrabold text-sw-ink transition duration-200 ease-out active:scale-[0.98] disabled:opacity-60">
              <GoogleMark /> {labels.google}
            </button>
          ) : (
            <button type="button" disabled title={labels.googleSoon} aria-label={`${labels.google} — ${labels.googleSoon}`} className="pressable flex min-h-14 w-full cursor-not-allowed items-center justify-center gap-3 rounded-full border border-sw-hairline bg-white/70 px-6 text-base font-extrabold text-sw-muted">
              <GoogleMark /> {labels.google}
              <span className="rounded-full bg-sw-mint px-2.5 py-1 text-xs font-bold text-sw-forest">{labels.googleSoon}</span>
            </button>
          )}
          <button type="button" className="pressable flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-white/80 px-6 text-base font-semibold text-sw-ink transition hover:bg-white" onClick={() => { setShowPin(true); speakLine(labels.pinEnter, lang) }}>
            <KeyRound className="h-5 w-5" aria-hidden /> {labels.pinUnlock}
          </button>
          <button type="button" disabled={busy} onClick={() => void biometric()} className="pressable flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-white/80 px-6 text-base font-semibold text-sw-ink transition hover:bg-white disabled:opacity-60">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Fingerprint className="h-5 w-5" aria-hidden />}
            {labels.biometric}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-center text-lg font-semibold text-sw-ink" aria-live="polite">
            {labels.pinEnter} {'•'.repeat(pin.length)}
          </p>
          <NumberPad value={pin} onChange={setPin} maxLength={6} lang={lang} speakDigits={false} />
          <button type="button" disabled={busy || pin.length < 4} onClick={() => void verifyPin()} className="pressable flex min-h-14 w-full items-center justify-center rounded-full bg-sw-ink px-6 text-base font-bold text-white transition active:scale-[0.98] disabled:opacity-60">
            {busy && <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />}
            {labels.pinUnlock}
          </button>
        </div>
      )}
    </div>
  )
}

function GoogleMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  )
}
