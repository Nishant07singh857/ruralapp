'use client'
// Google login option under the OTP form (owner rule 2026-12-21:
// quick-unlock options removed from the app — universal login is
// email code / password / Google only). Honest: real button only when
// the server reports Google configured, otherwise a disabled
// "coming soon" design-space button — never a fake login.
import * as React from 'react'
import { Loader2 } from 'lucide-react'
import { api } from '@/lib/api-client'
import { speakLine } from '@/components/app/auth/speak-line'
import { friendlyError } from '@/lib/friendly-error'

export function GoogleOption({
  lang,
  onDone,
  labels,
}: {
  lang: string
  onDone: (session: any) => void
  labels: { google: string; googleSoon: string; or: string }
}) {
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
    const msg = friendlyError(err, fallback)
    setError(msg)
    speakLine(msg, lang)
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
      {/* Dashed "or" divider (FemTech) */}
      <div className="flex items-center gap-4" aria-hidden>
        <span className="flex-1 border-t-[1.5px] border-dashed border-[#c9d4c0]" />
        <span className="text-base font-semibold text-sw-muted">{labels.or}</span>
        <span className="flex-1 border-t-[1.5px] border-dashed border-[#c9d4c0]" />
      </div>
      {error && (
        <div role="alert" className="rounded-3xl border border-destructive/30 bg-white/90 dark:bg-[#0d2f2a] px-4 py-3 text-base font-medium leading-relaxed text-destructive motion-safe:animate-[slide-up-fade_0.25s_ease-out]">
          {error}
        </div>
      )}
      {googleClientId ? (
        <button type="button" disabled={busy} onClick={() => void google()} className="pressable flex min-h-12 w-full items-center justify-center gap-3 rounded-full border border-input bg-white px-6 text-base font-bold text-sw-ink shadow-[0_14px_28px_-20px_rgba(11,59,54,0.6)] outline-none transition duration-200 ease-out hover:border-sw-olive/50 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 active:scale-[0.98] disabled:opacity-60">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <GoogleMark />} {labels.google}
        </button>
      ) : (
        // Full label on one line, never truncated (audit: the
        // coming-soon pill used to squeeze it off the card). The
        // pill wraps under the label only on very narrow cards.
        <button type="button" disabled title={labels.googleSoon} aria-label={`${labels.google} — ${labels.googleSoon}`} className="pressable flex min-h-14 w-full cursor-not-allowed flex-wrap items-center justify-center gap-x-1.5 gap-y-1 rounded-full border border-input bg-white/70 px-3 py-2 text-[0.8125rem] font-bold text-sw-muted dark:bg-white/10">
          <GoogleMark /> <span className="whitespace-nowrap">{labels.google}</span>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-sw-mint px-1.5 py-0.5 text-xs font-bold text-sw-forest">{labels.googleSoon}</span>
        </button>
      )}
    </div>
  )
}

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden className="shrink-0">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  )
}
