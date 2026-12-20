'use client'
// Email OTP login (papa 2026-12-13: mobile-number login removed entirely).
// Own email OTP (Resend->Brevo->SMTP server-side, fail-closed 503 shown
// honestly) + Google via UnlockOptions. Spoken guidance for voice-first users.
import * as React from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api-client'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { toast } from 'sonner'
import { Check, Loader2, Mail, Volume2 } from 'lucide-react'
import { speak } from '@/lib/voice/speech'
import { UnlockOptions } from '@/components/app/auth/unlock-options'
import { authInputCls, authPrimaryCls } from '@/components/app/auth/auth-chrome'
import { friendlyError } from '@/lib/friendly-error'

/** Six OTP boxes over one code string: auto-advance, paste fills all,
 *  backspace walks back. First box carries one-time-code autocomplete
 *  so SMS/email autofill still lands. */
function OtpBoxes({ value, onChange, labelFor }: {
  value: string
  onChange: (next: string) => void
  labelFor: (n: number) => string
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
          placeholder="·"
          className={`h-14 w-full min-w-0 flex-1 rounded-card min-[400px]:h-16 ${i === 3 ? 'ms-1.5 min-[400px]:ms-3' : ''} border bg-white text-center text-2xl min-[400px]:text-3xl font-extrabold tabular-nums text-sw-ink outline-none transition duration-200 ease-out placeholder:text-sw-muted focus-visible:border-sw-olive focus-visible:shadow-[0_0_0_4px_rgba(90,122,74,0.18)] ${
            value[i] ? 'border-sw-olive/60 bg-sw-mint/50' : 'border-sw-hairline'
          }`}
        />
      ))}
    </div>
  )
}

export function EmailOtpLogin({ onDone }: { onDone: (session: any) => void }) {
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

  const guide = () => speak(step === 'email' ? t('login.emailGuide') : t('login.otpGuide'), lang)

  const send = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError(t('login.emailInvalid')); return }
    setLoading(true); setError(null)
    try {
      const res = await api.post<{ resendAfterSec?: number }>('/auth/send-otp', { email: email.trim().toLowerCase(), purpose: 'login', lang })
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
      onDone(res.session)
    } catch (err: any) {
      setError(friendlyError(err, t('login.otpWrong')))
    } finally { setLoading(false) }
  }

  return (
    <div className="space-y-5">
      <button type="button" onClick={guide} className="pressable mx-auto flex min-h-12 items-center justify-center gap-2 rounded-full bg-white/80 px-5 text-base font-semibold text-sw-forest shadow-[0_12px_24px_-18px_rgba(11,61,42,0.6)] outline-none transition duration-200 ease-out hover:bg-white focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
        <Volume2 className="h-5 w-5" aria-hidden /> {t('login.listenGuide')}
      </button>
      {step === 'email' ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="otp-email" className="text-base font-extrabold text-sw-forest">{t('login.email')}</Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute start-5 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden />
              <Input id="otp-email" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className={`${authInputCls} ps-12`} />
            </div>
          </div>
          <button type="button" onClick={send} disabled={loading} className={authPrimaryCls}>
            {loading && <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />}
            {t('login.sendEmailOtp')}
          </button>
          <p className="text-center text-sm text-sw-muted">{t('login.newHereEmail')}</p>
        </>
      ) : (
        <>
          <p className="mx-auto flex w-fit max-w-full items-center gap-2 rounded-full bg-sw-mint px-4 py-2.5 text-center text-base font-semibold leading-snug text-sw-forest">
            <Mail className="h-5 w-5 shrink-0" aria-hidden />
            <span className="min-w-0 break-all">{t('login.otpSentTo', { email })}</span>
          </p>
          <div className="space-y-2">
            <p id="otp-code-label" className="text-base font-extrabold text-sw-forest">{t('login.otpCode')}</p>
            <div role="group" aria-labelledby="otp-code-label">
              <OtpBoxes value={otp} onChange={setOtp} labelFor={(n) => t('auth6.otp.digit', { n })} />
            </div>
            {otp.length === 6 ? (
              <p className="flex items-center gap-1.5 pt-1 text-base font-semibold text-sw-olive" role="status">
                <Check className="h-5 w-5 shrink-0" aria-hidden /> {t('auth6.otp.complete')}
              </p>
            ) : null}
          </div>
          <button type="button" onClick={verify} disabled={loading} className={authPrimaryCls}>
            {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
            {t('login.verifyOtp')}
          </button>
          {resendIn > 0 ? (
            <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-sw-hairline/70">
              <div className="h-full rounded-full bg-sw-olive transition-[width] duration-1000 ease-linear" style={{ width: `${Math.max(0, Math.min(100, (resendIn / 60) * 100))}%` }} />
            </div>
          ) : null}
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" className="pressable min-h-12 rounded-full px-3 text-base font-semibold text-sw-forest outline-none underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50" onClick={() => setStep('email')}>{t('login.changeEmail')}</button>
            <button type="button" disabled={resendIn > 0} className="pressable min-h-12 rounded-full px-3 text-base font-semibold text-sw-forest outline-none underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-50" onClick={send}>
              {resendIn > 0 ? t('login.resendIn', { sec: resendIn }) : t('login.resendOtp')}
            </button>
          </div>
        </>
      )}
      {error && <p role="alert" className="rounded-3xl border border-destructive/30 bg-white/90 p-4 text-base font-medium leading-relaxed text-destructive motion-safe:animate-[slide-up-fade_0.25s_ease-out]">{error}</p>}
      <UnlockOptions lang={lang} onDone={onDone} labels={{ pinUnlock: t('uni.pin.unlock'), pinEnter: t('uni.pin.enter'), biometric: t('uni.biometric'), google: t('uni.google'), googleSoon: t('auth2.googleSoon'), or: t('auth2.or'), back: t('common.back') }} />
    </div>
  )
}
