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
import { Loader2, Volume2 } from 'lucide-react'
import { speak } from '@/lib/voice/speech'
import { UnlockOptions } from '@/components/app/auth/unlock-options'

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
      else setError(err?.message || t('login.otpFailed'))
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
      setError(err?.message || t('login.otpWrong'))
    } finally { setLoading(false) }
  }

  return (
    <div className="space-y-5">
      <button type="button" onClick={guide} className="pressable mx-auto flex min-h-12 items-center justify-center gap-2 rounded-full bg-white/80 px-5 text-base font-semibold text-sw-forest">
        <Volume2 className="h-5 w-5" aria-hidden /> {t('login.listenGuide')}
      </button>
      {step === 'email' ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="otp-email" className="text-base font-extrabold text-sw-forest">{t('login.email')}</Label>
            <Input id="otp-email" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-14 rounded-full border border-sw-hairline bg-white px-6 text-lg shadow-none" />
          </div>
          <button type="button" onClick={send} disabled={loading} className="pressable flex min-h-14 w-full items-center justify-center rounded-full bg-sw-ink px-6 text-lg font-bold text-white transition active:scale-[0.98] disabled:opacity-60">
            {loading && <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />}
            {t('login.sendEmailOtp')}
          </button>
          <p className="text-center text-sm text-sw-muted">{t('login.newHereEmail')}</p>
        </>
      ) : (
        <>
          <p className="text-center text-base text-sw-ink">{t('login.otpSentTo', { email })}</p>
          <div className="space-y-2">
            <Label htmlFor="otp-code" className="text-base font-extrabold text-sw-forest">{t('login.otpCode')}</Label>
            <Input id="otp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} className="h-16 rounded-full border border-sw-hairline bg-white px-6 text-center text-3xl font-bold tabular-nums tracking-[0.35em] shadow-none [text-indent:0.35em]" />
          </div>
          <button type="button" onClick={verify} disabled={loading} className="pressable flex min-h-14 w-full items-center justify-center rounded-full bg-sw-ink px-6 text-lg font-bold text-white transition active:scale-[0.98] disabled:opacity-60">
            {loading && <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />}
            {t('login.verifyOtp')}
          </button>
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" className="pressable min-h-12 rounded-full px-3 text-base font-semibold text-sw-forest hover:underline" onClick={() => setStep('email')}>{t('login.changeEmail')}</button>
            <button type="button" disabled={resendIn > 0} className="pressable min-h-12 rounded-full px-3 text-base font-semibold text-sw-forest hover:underline disabled:opacity-50" onClick={send}>
              {resendIn > 0 ? t('login.resendIn', { sec: resendIn }) : t('login.resendOtp')}
            </button>
          </div>
        </>
      )}
      {error && <p role="alert" className="rounded-3xl bg-white/85 p-4 text-base font-medium text-destructive">{error}</p>}
      <UnlockOptions lang={lang} onDone={onDone} labels={{ pinUnlock: t('uni.pin.unlock'), pinEnter: t('uni.pin.enter'), biometric: t('uni.biometric'), google: t('uni.google'), googleSoon: t('auth2.googleSoon'), or: t('auth2.or') }} />
    </div>
  )
}
