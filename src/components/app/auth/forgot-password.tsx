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
  Loader2, ArrowLeft, Mail, KeyRound, Link as LinkIcon,
  CheckCircle2, AlertCircle, Copy,
} from 'lucide-react'
import { AuthCardHead, AuthFooter, AuthHeader, AuthVoiceHint, AuthBackdrop, SuccessMark, authInputCls, authPrimaryCls, AUTH_GRADIENT } from '@/components/app/auth/auth-chrome'
import { friendlyError } from '@/lib/friendly-error'

interface ForgotResponse {
  ok: boolean
  message: string
  resetToken?: string
  resetUrl?: string
}

export function ForgotPasswordScreen() {
  const t = useT()
  const setAuthView = useAppStore((s) => s.setAuthView)

  const [email, setEmail] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [result, setResult] = React.useState<ForgotResponse | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim()) {
      toast.error(t('auth.forgot.email') + ' ' + t('common.required').toLowerCase())
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await api.post<ForgotResponse>('/auth/forgot-password', { email: email.trim().toLowerCase() })
      setResult(res)
      if (res.resetToken) {
        toast.success(t('auth.forgot.success'))
      } else {
        toast.success(res.message || t('auth.forgot.success'))
      }
    } catch (err: any) {
      setError(friendlyError(err, 'Request failed'))
      toast.error(friendlyError(err, 'Request failed'))
    } finally {
      setLoading(false)
    }
  }

  const backToLogin = () => setAuthView('login')

  const copyToken = async () => {
    if (!result?.resetToken) return
    try {
      await navigator.clipboard.writeText(result.resetToken)
      setCopied(true)
      toast.success(t('pubv2.copied'))
    } catch {
      toast.error(t('pubv2.copyFailed'))
    }
  }

  return (
    <div className="femtech-auth relative flex min-h-dvh flex-col text-sw-ink" style={{ background: AUTH_GRADIENT }}>
      <AuthBackdrop />
      <AuthHeader />

      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6 pb-28 sm:py-10">
        <div className="auth-card auth-glass w-full rounded-sheet border border-white/90 bg-white/75 p-4 shadow-[0_24px_60px_-32px_rgba(18,33,26,0.35)] backdrop-blur-xl min-[400px]:p-6 sm:p-6">
          <AuthCardHead title={t('auth.forgot.title')} subtitle={t('auth.forgot.subtitle')} />
          <div className="space-y-4">
            {result ? (
              <div className="space-y-3">
                <div className="py-2 text-center">
                  <SuccessMark />
                  <p className="mt-4 text-lg font-bold text-sw-forest">{t('auth.forgot.success')}</p>
                  <p className="mx-auto mt-1.5 max-w-sm text-base leading-relaxed text-sw-muted">{result.message}</p>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-sw-muted">{t('auth6.forgot.again')}</p>
                </div>

                {result.resetToken && (
                  <>
                    <div className="space-y-1.5">
                      <Label className="flex items-center gap-1.5 text-base font-extrabold text-sw-forest"><KeyRound className="h-3 w-3" /> {t('auth.forgot.token')}</Label>
                      <div className="flex items-center gap-2">
                        <code className="block min-w-0 flex-1 break-all rounded-3xl bg-white px-4 py-3 font-mono text-sm text-sw-ink">
                          {result.resetToken}
                        </code>
                        <button type="button" onClick={copyToken} aria-label={t('pubv2.copyToken')} className={`pressable flex size-12 shrink-0 items-center justify-center rounded-full outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${copied ? 'bg-sw-forest text-sw-lime' : 'bg-white text-sw-forest hover:bg-sw-mint'}`}>
                          {copied ? <CheckCircle2 className="h-5 w-5" aria-hidden /> : <Copy className="h-5 w-5" aria-hidden />}
                        </button>
                      </div>
                      <p className="text-sm text-muted-foreground">{t('auth.forgot.tokenHint')}</p>
                    </div>
                    {result.resetUrl && (
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5 text-base font-extrabold text-sw-forest"><LinkIcon className="h-3 w-3" /> {t('auth.forgot.url')}</Label>
                        <code className="block break-all rounded-3xl bg-white px-4 py-3 font-mono text-sm text-sw-ink">
                          {result.resetUrl}
                        </code>
                      </div>
                    )}
                    <button type="button" className={authPrimaryCls} onClick={() => setAuthView('reset')}>
                      {t('auth.reset.title')}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-3">
                {error && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="forgot-email" className="flex items-center gap-1.5 text-base font-extrabold text-sw-forest">
                    <Mail className="h-3.5 w-3.5" /> {t('auth.forgot.email')}
                  </Label>
                  <Input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@example.com"
                    className={authInputCls}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <button type="submit" disabled={loading} className={authPrimaryCls}>
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Mail className="h-5 w-5" aria-hidden />}
                  {t('auth.forgot.submit')}
                </button>
              </form>
            )}

            <div className="border-t border-white/60 pt-3">
              <button type="button" onClick={backToLogin} className="pressable flex min-h-12 w-full items-center justify-center rounded-full px-4 text-base font-semibold text-sw-forest outline-none transition duration-200 ease-out hover:bg-white/70 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                <ArrowLeft className="mr-1.5 h-5 w-5 rtl:rotate-180" aria-hidden />
                {t('auth.forgot.back')}
              </button>
            </div>
          <AuthVoiceHint hint={t('auth.voiceHint')} />
          </div>
        </div>
      </main>

      <AuthFooter />
    </div>
  )
}
