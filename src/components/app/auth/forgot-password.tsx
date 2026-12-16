'use client'

import * as React from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import {
  Loader2, ArrowLeft, Mail, KeyRound, Link as LinkIcon,
  CheckCircle2, AlertCircle, Copy,
} from 'lucide-react'
import { AuthCardHead, AuthFooter, AuthHeader, AuthVoiceHint, AUTH_GRADIENT } from '@/components/app/auth/auth-chrome'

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
      setError(err?.message || 'Request failed')
      toast.error(err?.message || 'Request failed')
    } finally {
      setLoading(false)
    }
  }

  const backToLogin = () => setAuthView('login')

  const copyToken = async () => {
    if (!result?.resetToken) return
    try {
      await navigator.clipboard.writeText(result.resetToken)
      toast.success(t('pubv2.copied'))
    } catch {
      toast.error(t('pubv2.copyFailed'))
    }
  }

  return (
    <div className="femtech-auth flex min-h-dvh flex-col text-sw-ink" style={{ background: AUTH_GRADIENT }}>
      <AuthHeader />

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6 pb-28 sm:py-10">
        <div className="auth-card auth-glass w-full rounded-[2rem] border border-white/90 bg-white/75 p-6 shadow-[0_24px_60px_-32px_rgba(18,33,26,0.35)] backdrop-blur-xl sm:p-8">
          <AuthCardHead title={t('auth.forgot.title')} subtitle={t('auth.forgot.subtitle')} />
          <div className="space-y-4">
            {result ? (
              <div className="space-y-3">
                <Alert className="rounded-3xl border-transparent bg-white/85 text-sw-forest">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>{t('auth.forgot.success')}</AlertTitle>
                  <AlertDescription>{result.message}</AlertDescription>
                </Alert>

                {result.resetToken && (
                  <>
                    <div className="space-y-1.5">
                      <Label className="flex items-center gap-1.5 text-base font-semibold text-sw-ink"><KeyRound className="h-3 w-3" /> {t('auth.forgot.token')}</Label>
                      <div className="flex items-center gap-2">
                        <code className="block min-w-0 flex-1 break-all rounded-3xl bg-white px-4 py-3 font-mono text-sm text-sw-ink">
                          {result.resetToken}
                        </code>
                        <button type="button" onClick={copyToken} aria-label={t('pubv2.copyToken')} className="pressable flex size-12 shrink-0 items-center justify-center rounded-full bg-white text-sw-forest">
                          <Copy className="h-5 w-5" aria-hidden />
                        </button>
                      </div>
                      <p className="text-[13px] text-muted-foreground">{t('auth.forgot.tokenHint')}</p>
                    </div>
                    {result.resetUrl && (
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5 text-base font-semibold text-sw-ink"><LinkIcon className="h-3 w-3" /> {t('auth.forgot.url')}</Label>
                        <code className="block break-all rounded-3xl bg-white px-4 py-3 font-mono text-sm text-sw-ink">
                          {result.resetUrl}
                        </code>
                      </div>
                    )}
                    <button type="button" className="pressable flex min-h-14 w-full items-center justify-center rounded-full bg-sw-ink px-6 text-lg font-bold text-white disabled:opacity-60" onClick={() => setAuthView('reset')}>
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
                  <Label htmlFor="forgot-email" className="flex items-center gap-1.5 text-base font-semibold text-sw-ink">
                    <Mail className="h-3.5 w-3.5" /> {t('auth.forgot.email')}
                  </Label>
                  <Input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@example.com"
                    className="h-14 rounded-full border border-sw-hairline bg-white px-6 text-lg shadow-none"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <button type="submit" disabled={loading} className="pressable flex min-h-14 w-full items-center justify-center rounded-full bg-sw-ink px-6 text-lg font-bold text-white disabled:opacity-60">
                  {loading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden /> : <Mail className="mr-2 h-5 w-5" aria-hidden />}
                  {t('auth.forgot.submit')}
                </button>
              </form>
            )}

            <div className="border-t border-white/60 pt-3">
              <button type="button" onClick={backToLogin} className="pressable flex min-h-12 w-full items-center justify-center rounded-full px-4 text-base font-semibold text-sw-forest hover:bg-white/70">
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
