'use client'
// Google login option under the OTP form (owner rule 2026-12-21:
// quick-unlock options removed from the app — universal login is
// email code / password / Google only). Honest (audit A-06 / P2):
// real button only when the server reports Google configured;
// otherwise NO dead disabled button — a plain visible note says
// Google is not active yet and to use the email code. While the
// availability check is in flight nothing is claimed either way.
import * as React from 'react'
import { Loader2 } from 'lucide-react'
import { api } from '@/lib/api-client'
import { speakLine } from '@/components/app/auth/speak-line'
import { friendlyError } from '@/lib/friendly-error'

// Module cache: once availability is known (server payload or a
// completed check), remounts render the resolved state immediately.
let cachedClientId: string | null | undefined

export function GoogleOption({
  lang,
  onDone,
  labels,
  initialClientId,
}: {
  lang: string
  onDone: (session: any) => void
  labels: { google: string; googleSoon: string; googleSoonNote: string; or: string; retry?: string; checkFailed?: string }
  /** Server-resolved availability: client id, null = not configured,
   *  undefined = unknown (fall back to the bounded client check). */
  initialClientId?: string | null
}) {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const known = initialClientId !== undefined ? initialClientId : cachedClientId
  const [googleClientId, setGoogleClientId] = React.useState<string | null>(known ?? null)
  const [checked, setChecked] = React.useState(known !== undefined)
  // A failed availability CHECK (network/server) is not the same as
  // "Google not configured" — claiming "coming soon" on a network
  // blip is a lie. Keep them distinct, with retry for the check.
  const [checkError, setCheckError] = React.useState<string | null>(null)
  const [checkNonce, setCheckNonce] = React.useState(0)

  React.useEffect(() => {
    // Server payload (or an earlier check) already resolved this:
    // render the honest state on first paint, no fetch at all.
    if (known !== undefined && checkNonce === 0) return
    let cancelled = false
    setChecked(false)
    setCheckError(null)
    // Bounded check (fix round 4): 1.5s hard bound — the abort timer
    // settles the UI itself, so even a fetch that ignores the signal
    // cannot leave a bare checking box on screen.
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      controller.abort()
      if (!cancelled) {
        setCheckError(labels.checkFailed ?? labels.googleSoonNote)
        setChecked(true)
      }
    }, 1500)
    api
      .get<{ available: boolean; clientId: string | null }>('/auth/google', { signal: controller.signal })
      .then((res) => {
        cachedClientId = res.available ? res.clientId : null
        if (!cancelled && res.available) setGoogleClientId(res.clientId)
      })
      .catch((err) => { if (!cancelled && !controller.signal.aborted) setCheckError(friendlyError(err)) })
      .finally(() => { window.clearTimeout(timer); if (!cancelled) setChecked(true) })
    return () => { cancelled = true; window.clearTimeout(timer); controller.abort() }
  }, [checkNonce])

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
      const res = await api.post<{ session: any; preferredLanguage?: string }>('/auth/google', { idToken })
      onDone({ ...res.session, preferredLanguage: res.preferredLanguage })
    } catch (err: any) {
      fail(err, labels.google)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      {/* Reserved swap height below: checking / note / button all
          occupy the same box, so nothing shifts when it resolves. */}
      {/* Dashed "or" divider (FemTech) */}
      <div className="flex items-center gap-4" aria-hidden>
        <span className="flex-1 border-t-[1.5px] border-dashed border-[#c9d4c0]" />
        <span className="text-base font-semibold text-sw-muted">{labels.or}</span>
        <span className="flex-1 border-t-[1.5px] border-dashed border-[#c9d4c0]" />
      </div>
      {error && (
        <div role="alert" className="rounded-sheet border border-destructive/30 bg-white/90 dark:bg-[#0d2f2a] px-4 py-3 text-base font-medium leading-relaxed text-destructive motion-safe:animate-[slide-up-fade_0.25s_ease-out]">
          {error}
        </div>
      )}
      {googleClientId ? (
        <button type="button" disabled={busy} onClick={() => void google()} className="pressable flex min-h-14 w-full flex-nowrap items-center justify-center gap-x-3 rounded-[0.75rem] border border-input bg-white px-4 py-2 text-center text-base font-bold leading-snug text-sw-ink shadow-[0_14px_28px_-20px_rgba(11,59,54,0.6)] outline-none transition duration-200 ease-out hover:border-sw-olive/50 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 active:scale-[0.98] disabled:opacity-60">
          {busy ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden /> : <GoogleMark />}
          <span className="min-w-0 whitespace-nowrap">{labels.google}</span>
        </button>
      ) : !checked ? (
        // Availability unknown: reserve the exact box the resolved
        // state will occupy (same height/border, spinner instead of
        // the mark) and claim nothing — never a fake active button
        // that morphs into "coming soon" (re-audit layout shift).
        <p aria-busy="true" className="flex min-h-14 w-full items-center justify-center gap-x-2.5 rounded-[0.75rem] border border-dashed border-input px-4 text-center text-sm font-semibold leading-relaxed text-sw-muted">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden />
          <span className="min-w-0">{labels.google}…</span>
        </p>
      ) : checkError ? (
        // Check failed: honest error + retry, never "coming soon".
        <div role="alert" className="flex w-full flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-card border border-destructive/30 bg-white/70 px-4 py-3 text-center text-base leading-relaxed text-destructive dark:bg-white/10">
          <span className="min-w-0">{checkError}</span>
          <button
            type="button"
            onClick={() => setCheckNonce((n) => n + 1)}
            className="pressable inline-flex min-h-12 shrink-0 items-center rounded-[0.75rem] border border-input bg-white px-4 font-bold text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 dark:bg-white/10 dark:text-sw-cream"
          >
            {labels.retry ?? 'Retry'}
          </button>
        </div>
      ) : (
        // Not configured: no dead box/button — one minimal honest
        // line under the working form (re-audit 8: the tall dashed
        // "coming soon" box read as a broken control).
        // Report §4: a lone "G" read as a broken button. This is a
        // plainly-labelled note box (heading + explanation), not a
        // control — nothing here is tappable or looks tappable.
        <div role="note" className="w-full rounded-[0.75rem] border border-dashed border-input bg-white/50 px-4 py-3 text-center dark:bg-white/5">
          <p className="flex items-center justify-center gap-2 text-sm font-bold text-sw-forest">
            <GoogleMark /> {labels.google}: {labels.googleSoon}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-sw-muted">{labels.googleSoonNote}</p>
        </div>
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
