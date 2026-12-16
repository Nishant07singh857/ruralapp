'use client'

import * as React from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api-client'
import { ENABLED_LANGUAGES, i18nVersion, loadLanguage, subscribeI18n, translate } from '@/lib/i18n'
import { useAppStore, type Lang } from '@/store/app-store'
import { toast } from 'sonner'
import { Loader2, Phone, KeyRound, User, HeartHandshake, Volume2 } from 'lucide-react'
import { NumberPad, speakLine } from '@/components/app/auth/number-pad'
import { UnlockOptions } from '@/components/app/auth/unlock-options'

// Patient phone-OTP onboarding, Hindi-first: mobile number -> 6-digit OTP
// -> minimal name/language profile (new users only). Existing numbers log
// straight in. Errors are honest: if SMS is not configured on the server,
// the server error is shown — the UI never claims an OTP was sent.
// Large touch targets (h-14) throughout for low-end phones / first-time users.

type Step = 'phone' | 'otp' | 'profile'

// All 13 enabled languages, native-script labels from the registry.
const PROFILE_LANGS: { code: Lang; label: string }[] = ENABLED_LANGUAGES.map((l) => ({
  code: l.code as Lang,
  label: l.nativeName,
}))

function normalizeNational(raw: string): string | null {
  let d = raw.replace(/[\s\-()]/g, '')
  if (d.startsWith('+91')) d = d.slice(3)
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return /^[6-9]\d{9}$/.test(d) ? d : null
}

export function PhoneOtpLogin({ onDone }: { onDone: (session: any, user: any) => void }) {
  const setLang = useAppStore((s) => s.setLang)
  // Hindi is the default language for this flow; user can switch to English.
  const [flowLang, setFlowLang] = React.useState<'hi' | 'en'>('hi')
  // Lazy per-language dictionary chunks (partition F): load + re-render.
  React.useSyncExternalStore(subscribeI18n, i18nVersion, i18nVersion)
  React.useEffect(() => { void loadLanguage(flowLang) }, [flowLang])
  const t = React.useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(flowLang, key, vars),
    [flowLang],
  )

  const [step, setStep] = React.useState<Step>('phone')
  const [phone, setPhone] = React.useState('')
  const [otp, setOtp] = React.useState('')
  const [name, setName] = React.useState('')
  const [profileLang, setProfileLang] = React.useState<Lang>('hi')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [resendIn, setResendIn] = React.useState(0)
  const pendingSession = React.useRef<{ session: any; user: any } | null>(null)

  React.useEffect(() => {
    if (resendIn <= 0) return
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(id)
  }, [resendIn])

  // Voice-guided: speak the step guidance when the step/language changes
  // (only after a user gesture has happened on this screen, so browsers
  // that block autoplay speech simply stay silent until Listen is tapped).
  const interacted = React.useRef(false)
  React.useEffect(() => {
    if (!interacted.current) return
    if (step === 'phone') speakLine(t('uni.voice.phone'), flowLang)
    else if (step === 'otp') speakLine(t('uni.voice.otp'), flowLang)
  }, [step, flowLang, t])

  // WebOTP API: auto-read the SMS OTP where supported (Android Chrome).
  // Falls back silently to manual entry / one-time-code autocomplete.
  React.useEffect(() => {
    if (step !== 'otp' || typeof window === 'undefined') return
    const controller = new AbortController()
    const credentials = (navigator as any).credentials
    if (!credentials?.get) return
    credentials
      .get({ otp: { transport: ['sms'] }, signal: controller.signal })
      .then((credential: any) => {
        const code = String(credential?.code || '').replace(/\D/g, '').slice(0, 6)
        if (code.length === 6) setOtp(code)
      })
      .catch(() => { /* unsupported / dismissed: manual entry */ })
    return () => controller.abort()
  }, [step])

  // Zero-learning: every error is also spoken simply in the chosen language.
  const showError = React.useCallback((msg: string) => {
    setError(msg)
    speakLine(msg, flowLang)
  }, [flowLang])

  const errorFor = (err: any, fallbackKey: string): string => {
    switch (err?.code) {
      case 'OTP_DELIVERY_NOT_CONFIGURED': return t('otp.notConfigured')
      case 'OTP_DELIVERY_FAILED': return t('otp.deliveryFailed')
      case 'OTP_RESEND_TOO_SOON': return t('otp.tooSoon')
      case 'INVALID_PHONE': return t('otp.invalidPhone')
      case 'OTP_EXPIRED': return t('otp.expired')
      case 'OTP_TOO_MANY_ATTEMPTS': return t('otp.tooMany')
      case 'INVALID_OTP': return t('otp.wrong')
      default: return err?.message || t(fallbackKey)
    }
  }

  const sendOtp = async () => {
    interacted.current = true
    const national = normalizeNational(phone)
    if (!national) {
      showError(t('otp.invalidPhone'))
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await api.post<{ resendAfterSec?: number }>('/auth/send-otp', {
        phone: national,
        purpose: 'login',
        lang: flowLang,
      })
      setPhone(national)
      setOtp('')
      setStep('otp')
      setResendIn(res.resendAfterSec ?? 60)
    } catch (err: any) {
      showError(errorFor(err, 'otp.deliveryFailed'))
      if (err?.code === 'OTP_RESEND_TOO_SOON') {
        // An OTP was already sent moments ago; let them enter it.
        setPhone(national)
        setStep('otp')
        setResendIn(err?.raw?.error?.details?.retryAfterSec ?? 30)
      }
    } finally {
      setLoading(false)
    }
  }

  const verifyOtp = async () => {
    if (!/^\d{6}$/.test(otp)) {
      showError(t('otp.invalidCode'))
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await api.post<{ session: any; user: any; needsProfile?: boolean }>('/auth/verify-otp', {
        phone,
        otp,
        purpose: 'login',
      })
      if (res.needsProfile) {
        pendingSession.current = { session: res.session, user: res.user }
        setProfileLang(flowLang)
        setStep('profile')
      } else {
        if (res.user?.preferredLanguage) setLang(res.user.preferredLanguage as Lang)
        toast.success(t('otp.welcome', { name: res.user?.name || '' }))
        onDone(res.session, res.user)
      }
    } catch (err: any) {
      showError(errorFor(err, 'otp.wrong'))
      if (err?.code === 'OTP_EXPIRED' || err?.code === 'OTP_TOO_MANY_ATTEMPTS') setResendIn(0)
    } finally {
      setLoading(false)
    }
  }

  const saveProfile = async () => {
    if (name.trim().length < 2) {
      showError(t('otp.profile.nameRequired'))
      return
    }
    setLoading(true)
    setError(null)
    try {
      await api.post('/auth/complete-profile', { name: name.trim(), preferredLanguage: profileLang })
      setLang(profileLang)
      const pending = pendingSession.current
      toast.success(translate(profileLang === 'hi' ? 'hi' : 'en', 'otp.welcome', { name: name.trim() }))
      if (pending) {
        onDone({ ...pending.session, name: name.trim() }, { ...pending.user, name: name.trim(), preferredLanguage: profileLang })
      }
    } catch (err: any) {
      showError(err?.message || t('common.error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-lg font-semibold leading-tight">
            {step === 'profile' ? t('otp.profile.title') : t('otp.title')}
          </div>
          <p className="text-sm text-muted-foreground">
            {step === 'profile' ? t('otp.profile.subtitle') : t('otp.subtitle')}
          </p>
        </div>
        <button
          type="button"
          aria-label={t('uni.voice.listen')}
          onClick={() => { interacted.current = true; speakLine(step === 'otp' ? t('uni.voice.otp') : t('uni.voice.phone'), flowLang) }}
          className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border border-border bg-background"
        >
          <Volume2 className="h-6 w-6" />
        </button>
        <div className="flex shrink-0 rounded-full border border-border overflow-hidden" role="group" aria-label="Language / भाषा">
          {(['hi', 'en'] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setFlowLang(l)}
              className={`min-h-11 px-3 text-sm font-medium ${flowLang === l ? 'bg-primary text-primary-foreground' : 'bg-background'}`}
            >
              {l === 'hi' ? 'हिंदी' : 'English'}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          {error}
        </div>
      )}

      {step === 'phone' && (
        <form
          onSubmit={(e) => { e.preventDefault(); void sendOtp() }}
          className="space-y-3"
        >
          <div className="space-y-1.5">
            <Label htmlFor="otp-phone" className="flex items-center gap-1.5 text-base">
              <Phone className="h-4 w-4" /> {t('otp.phone')}
            </Label>
            <div className="flex items-stretch gap-2">
              <span className="flex items-center rounded-md border border-input bg-muted/40 px-3 text-base font-medium">+91</span>
              <Input
                id="otp-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                placeholder={t('otp.phone.placeholder')}
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s]/g, '').slice(0, 15))}
                className="h-14 text-lg tracking-wide"
                autoFocus
              />
            </div>
          </div>
          <Button type="submit" className="h-14 w-full text-base" disabled={loading}>
            {loading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : null}
            {loading ? t('otp.sending') : t('otp.send')}
          </Button>
          <NumberPad value={phone.replace(/\D/g, '').slice(-10)} onChange={(v) => { interacted.current = true; setPhone(v) }} maxLength={10} lang={flowLang} />
        </form>
      )}

      {step === 'otp' && (
        <form
          onSubmit={(e) => { e.preventDefault(); void verifyOtp() }}
          className="space-y-3"
        >
          <p className="text-sm text-muted-foreground">{t('otp.sentTo', { phone: `+91 ${phone}` })}</p>
          <div className="space-y-1.5">
            <Label htmlFor="otp-code" className="flex items-center gap-1.5 text-base">
              <KeyRound className="h-4 w-4" /> {t('otp.code')}
            </Label>
            <Input
              id="otp-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={t('otp.code.placeholder')}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="h-14 text-center text-2xl font-semibold tracking-[0.4em]"
              autoFocus
            />
          </div>
          <Button type="submit" className="h-14 w-full text-base" disabled={loading || otp.length !== 6}>
            {loading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : null}
            {loading ? t('otp.verifying') : t('otp.verify')}
          </Button>
          <NumberPad value={otp} onChange={setOtp} maxLength={6} lang={flowLang} />
          <div className="flex items-center justify-between">
            <button
              type="button"
              disabled={loading || resendIn > 0}
              onClick={() => void sendOtp()}
              className="min-h-11 px-1 text-sm font-medium text-primary disabled:text-muted-foreground"
            >
              {resendIn > 0 ? t('otp.resendIn', { sec: resendIn }) : t('otp.resend')}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => { setStep('phone'); setOtp(''); setError(null) }}
              className="min-h-11 px-1 text-sm text-muted-foreground underline"
            >
              {t('otp.changeNumber')}
            </button>
          </div>
        </form>
      )}

      {step === 'profile' && (
        <form
          onSubmit={(e) => { e.preventDefault(); void saveProfile() }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="otp-name" className="flex items-center gap-1.5 text-base">
              <User className="h-4 w-4" /> {t('otp.profile.name')}
            </Label>
            <Input
              id="otp-name"
              type="text"
              autoComplete="name"
              placeholder={t('otp.profile.name.placeholder')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-14 text-lg"
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-base">{t('otp.profile.language')}</Label>
            <div className="flex flex-wrap gap-2">
              {PROFILE_LANGS.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => setProfileLang(l.code)}
                  className={`min-h-12 rounded-full border px-4 text-base font-medium ${
                    profileLang === l.code
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
          <Button type="submit" className="h-14 w-full text-base" disabled={loading}>
            {loading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : null}
            {loading ? t('otp.profile.saving') : t('otp.profile.save')}
          </Button>
        </form>
      )}

      {step === 'phone' && (
        <UnlockOptions
          lang={flowLang}
          onDone={(session) => onDone(session, null)}
          labels={{
            pinUnlock: t('uni.pin.unlock'),
            pinEnter: t('uni.pin.enter'),
            biometric: t('uni.biometric'),
            google: t('uni.google'),
            googleSoon: t('auth2.googleSoon'),
            or: t('auth2.or'),
          }}
        />
      )}

      <div className="flex items-start gap-2 rounded-lg border border-border bg-secondary px-3 py-2.5 text-sm text-success">
        <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{t('otp.assisted')}</span>
      </div>
    </div>
  )
}
