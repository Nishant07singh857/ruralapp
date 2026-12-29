'use client'

import * as React from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import {
  Loader2, ArrowLeft, Mail, AlertCircle,
} from 'lucide-react'
import { AuthCardHead, AuthFooter, AuthHeader, AuthLegalLine, AuthSidePanel, useAuthTitle, authCardCls, authMainCls, AuthBackdrop, SuccessMark, authInputCls, authPrimaryCls, authPageCls } from '@/components/app/auth/auth-chrome'
import { friendlyError } from '@/lib/friendly-error'

interface ForgotResponse {
  ok: boolean
  message: string
}

export function ForgotPasswordScreen() {
  const t = useT()
  const setAuthView = useAppStore((s) => s.setAuthView)
  useAuthTitle(t('auth.forgot.title'))

  const [email, setEmail] = React.useState('')
  React.useEffect(() => {
    try {
      const saved = sessionStorage.getItem('swasth-forgot-email')
      if (saved) setEmail(saved)
    } catch { /* ignore */ }
  }, [])
  const [loading, setLoading] = React.useState(false)
  const [result, setResult] = React.useState<ForgotResponse | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(t('login.emailInvalid'))
      document.getElementById('forgot-email')?.focus()
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await api.post<ForgotResponse>('/auth/forgot-password', { email: email.trim().toLowerCase() })
      setResult(res)
      // Server message is generic English (anti-enumeration); the UI
      // shows the localised equivalent, never the raw string.
      toast.success(t('auth.forgot.success'))
    } catch (err: any) {
      setError(friendlyError(err, 'Request failed'))
      toast.error(friendlyError(err, 'Request failed'))
    } finally {
      setLoading(false)
    }
  }

  const backToLogin = () => setAuthView('login')


  return (
    <div className={authPageCls}>
      <AuthBackdrop />
      <AuthHeader />

      <main id="main-content" tabIndex={-1} className={`${authMainCls} outline-none`}>
        <div className={`order-1 lg:order-2 ${authCardCls}`}>
          <AuthCardHead title={t('auth.forgot.title')} subtitle={t('auth.forgot.subtitle')} />
          <div className="space-y-4">
            {result ? (
              <div className="space-y-3">
                <div className="py-2 text-center">
                  <SuccessMark />
                  <p className="mt-4 text-lg font-bold text-sw-forest">{t('auth.forgot.success')}</p>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-sw-muted">{t('auth6.forgot.again')}</p>
                  <button type="button" disabled={loading} onClick={() => { setResult(null) }} className="pressable mx-auto mt-4 flex min-h-12 items-center rounded-full px-4 text-base font-semibold text-sw-forest outline-none underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                    {t('login.resendOtp')}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submit} noValidate className="space-y-3">
                {error && (
                  <Alert variant="destructive" id="forgot-error">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="forgot-email" className="flex items-center gap-1.5 text-sm font-bold text-sw-forest">
                    <Mail className="h-3.5 w-3.5" aria-hidden /> {t('auth.forgot.email')} <span aria-hidden className="text-sw-olive">*</span>
                  </Label>
                  <Input
                    id="forgot-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    placeholder="you@example.com"
                    className={authInputCls}
                    value={email}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'forgot-error' : undefined}
                    onChange={(e) => { setEmail(e.target.value); setError(null) }}
                  />
                </div>
                <button type="submit" disabled={loading} aria-busy={loading || undefined} className={authPrimaryCls}>
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Mail className="h-5 w-5" aria-hidden />}
                  {t('auth.forgot.submit')}
                </button>
              </form>
            )}

            <AuthLegalLine />
            <div className="border-t border-white/60 pt-3">
              <button type="button" onClick={backToLogin} className="pressable flex min-h-12 w-full items-center justify-center rounded-full px-4 text-base font-semibold text-sw-forest outline-none transition duration-200 ease-out hover:bg-white/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                <ArrowLeft className="me-1.5 h-5 w-5 rtl:rotate-180" aria-hidden />
                {t('auth.forgot.back')}
              </button>
            </div>
          </div>
        </div>
        <AuthSidePanel variant="forgot" />
      </main>

      <AuthFooter />
    </div>
  )
}
