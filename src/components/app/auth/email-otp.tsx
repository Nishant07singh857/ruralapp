'use client'
// Email OTP login (papa 2026-12-13: mobile-number login removed entirely).
// Own email OTP (Resend->Brevo->SMTP server-side, fail-closed 503 shown
// honestly) + Google via GoogleOption. Spoken guidance for voice-first users.
import * as React from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api-client'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { toast } from 'sonner'
import Link from 'next/link'
import { Check, Loader2, Mail } from 'lucide-react'
import { speak } from '@/lib/voice/speech'
import { GoogleOption } from '@/components/app/auth/google-option'
import { authInputCls, authPrimaryCls } from '@/components/app/auth/auth-chrome'
import { friendlyError } from '@/lib/friendly-error'

/** Six OTP boxes over one code string: auto-advance, paste fills all,
 *  backspace walks back. First box carries one-time-code autocomplete
 *  so SMS/email autofill still lands. */
function OtpBoxes({ value, onChange, labelFor, invalid, describedBy }: {
  value: string
  onChange: (next: string) => void
  labelFor: (n: number) => string
  invalid?: boolean
  describedBy?: string
}) {
  const refs = React.useRef<Array<HTMLInputElement | null>>([])
  React.useEffect(() => { refs.current[0]?.focus() }, [])
  const setDigit = (i: number, raw: string) => {
    const digits = raw.replace(/\D/g, '')
    if (!digits) {
      onChange((value.slice(0, i) + value.slice(i + 1)).slice(0, 6))
      return
    }
    const next = (value.slice(0, i) + digits + value.slice(i + digits.length)).slice(0, 6)
    onChange(next)
    refs.current[Math.min(5, i + digits.length)]?.focus()
  }
  return (
    <div className="flex justify-between gap-1.5 min-[400px]:gap-2" dir="ltr">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <input
          key={i}
          type="password"
          ref={(el) => { refs.current[i] = el }}
          value={value[i] ?? ''}
          onChange={(e) => setDigit(i, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !value[i] && i > 0) refs.current[i - 1]?.focus()
            if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus()
            if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus()
          }}
          onPaste={(e) => {
            e.preventDefault()
            setDigit(0, e.clipboardData.getData('text'))
          }}
          inputMode="numeric"
          enterKeyHint="done"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={labelFor(i + 1)}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          placeholder="·"
          className={`h-12 w-full min-w-0 flex-1 rounded-card ${i === 3 ? 'ms-1.5 min-[400px]:ms-3' : ''} border bg-white text-center dark:bg-[#0d2f2a] dark:text-[var(--sw-cream)] text-xl font-bold tabular-nums text-sw-ink outline-none transition duration-200 ease-out placeholder:text-sw-muted focus-visible:border-sw-olive focus-visible:shadow-[0_0_0_4px_rgba(138,100,20,0.18)] ${
            value[i] ? 'border-sw-olive bg-sw-mint/50 dark:bg-white/10' : 'border-input'
          }`}
        />
      ))}
    </div>
  )
}

export function EmailOtpLogin({ onDone, googleClientId }: { onDone: (session: any) => void; googleClientId?: string | null }) {
  const t = useT()
  const lang = useAppStore((s) => s.lang) as string
  const [step, setStep] = React.useState<'email' | 'otp'>('email')
  const [email, setEmail] = React.useState('')
  const [otp, setOtp] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [resendIn, setResendIn] = React.useState(0)

  React.useEffect(() => {
    if (resendIn <= 0) return
    const id = setInterval(() => setResendIn((v) => Math.max(0, v - 1)), 1000)
    return () => clearInterval(id)
  }, [resendIn])

  const send = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError(t('login.emailInvalid')); return }
    setLoading(true); setError(null)
    try {
      const res = await api.post<{ resendAfterSec?: number }>('/auth/send-otp', { email: email.trim().toLowerCase(), purpose: 'login', lang })
      setOtp('')
      setStep('otp'); setResendIn(res.resendAfterSec ?? 60)
      speak(t('login.otpGuide'), lang)
    } catch (err: any) {
      if (err?.code === 'OTP_RESEND_TOO_SOON') { setStep('otp'); setResendIn(err?.raw?.error?.details?.retryAfterSec ?? 30) }
      else setError(friendlyError(err, t('login.otpFailed')))
    } finally { setLoading(false) }
  }

  const verify = async () => {
    if (!/^\d{6}$/.test(otp)) { setError(t('login.otpInvalid')); return }
    setLoading(true); setError(null)
    try {
      const res = await api.post<{ session: any; user: any }>('/auth/verify-otp', { email: email.trim().toLowerCase(), otp, purpose: 'login' })
      toast.success(t('otp.welcome', { name: res.user?.name || '' }))
      onDone({ ...res.session, preferredLanguage: res.user?.preferredLanguage })
    } catch (err: any) {
      setError(friendlyError(err, t('login.otpWrong')))
    } finally { setLoading(false) }
  }

  return (
    <div className="space-y-3">
      {step === 'email' ? (
        <form
          noValidate
          className="space-y-3"
          onSubmit={(e) => { e.preventDefault(); void send() }}
        >
          <div className="space-y-2">
            <Label htmlFor="otp-email" className="text-sm font-bold text-sw-forest">{t('login.email')} <span aria-hidden className="text-sw-olive">*</span></Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden />
              <Input id="otp-email" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => { setEmail(e.target.value); setError(null) }} aria-invalid={error ? true : undefined} aria-describedby={error ? 'otp-error' : undefined} className={`${authInputCls} ps-11`} />
            </div>
          </div>
          <button type="submit" disabled={loading} aria-busy={loading || undefined} className={authPrimaryCls}>
            {loading && <Loader2 className="me-2 h-5 w-5 animate-spin" aria-hidden />}
            {t('login.sendEmailOtp')}
          </button>
          <p className="flex flex-wrap items-center justify-center gap-x-1.5 text-center text-sm text-sw-muted">
            {t('login.newHereEmail')}
            <Link href="/register" prefetch={false} className="inline-flex min-h-12 items-center rounded-full px-1 font-bold text-sw-forest underline underline-offset-4 outline-none transition hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              {t('auth.tab.apply')}
            </Link>
          </p>
        </form>
      ) : (
        <form
          noValidate
          className="space-y-3"
          onSubmit={(e) => { e.preventDefault(); void verify() }}
        >
          <p className="mx-auto flex w-fit max-w-full items-center gap-2 rounded-full bg-sw-mint px-4 py-2.5 text-center text-base font-semibold leading-snug text-sw-forest">
            <Mail className="h-5 w-5 shrink-0" aria-hidden />
            <span className="min-w-0 break-all">{t('login.otpSentTo', { email })}</span>
          </p>
          <div className="space-y-2">
            <p id="otp-code-label" className="text-sm font-bold text-sw-forest">{t('login.otpCode')}</p>
            <div role="group" aria-labelledby="otp-code-label">
              <OtpBoxes value={otp} onChange={(v) => { setOtp(v); setError(null) }} labelFor={(n) => t('auth6.otp.digit', { n })} invalid={!!error} describedBy={error ? 'otp-error' : undefined} />
            </div>
            {otp.length === 6 ? (
              <p className="flex items-center gap-1.5 pt-1 text-base font-semibold text-sw-olive" role="status">
                <Check className="h-5 w-5 shrink-0" aria-hidden /> {t('auth6.otp.complete')}
              </p>
            ) : null}
          </div>
          <button type="submit" disabled={loading} aria-busy={loading || undefined} className={authPrimaryCls}>
            {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
            {t('login.verifyOtp')}
          </button>
          {resendIn > 0 ? (
            <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-sw-hairline/70">
              <div className="h-full rounded-full bg-sw-olive transition-[width] duration-1000 ease-linear" style={{ width: `${Math.max(0, Math.min(100, (resendIn / 60) * 100))}%` }} />
            </div>
          ) : null}
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" className="pressable min-h-12 rounded-full px-3 text-base font-semibold text-sw-forest outline-none underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50" onClick={() => { setOtp(''); setError(null); setStep('email') }}>{t('login.changeEmail')}</button>
            <button type="button" disabled={resendIn > 0} className="pressable min-h-12 rounded-full px-3 text-base font-semibold text-sw-forest outline-none underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-50" onClick={() => void send()}>
              {resendIn > 0 ? t('login.resendIn', { sec: resendIn }) : t('login.resendOtp')}
            </button>
          </div>
        </form>
      )}
      {error && <p id="otp-error" role="alert" className="rounded-sheet border border-destructive/30 bg-white/90 p-4 dark:bg-[#0d2f2a] text-base font-medium leading-relaxed text-destructive motion-safe:animate-[slide-up-fade_0.25s_ease-out]">{error}</p>}
      {/* Google is an alternative to starting login — once a code is
          sent it only distracts from entering it (audit A-06). */}
      {step === 'email' && (
        <GoogleOption initialClientId={googleClientId} lang={lang} onDone={onDone} labels={{ google: t('uni.google'), googleSoon: t('auth2.googleSoon'), googleSoonNote: t('auth2.googleSoonNote'), or: t('auth2.or'), retry: t('common.retry'), checkFailed: t('common.error') }} />
      )}
    </div>
  )
}
