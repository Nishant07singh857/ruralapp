'use client'

import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import {
  Loader2, HeartPulse, ArrowLeft, Mail, KeyRound, Link as LinkIcon,
  CheckCircle2, AlertCircle, Globe, Copy,
} from 'lucide-react'

interface ForgotResponse {
  ok: boolean
  message: string
  resetToken?: string
  resetUrl?: string
}

export function ForgotPasswordScreen() {
  const t = useT()
  const setAuthView = useAppStore((s) => s.setAuthView)
  const setLang = useAppStore((s) => s.setLang)
  const lang = useAppStore((s) => s.lang)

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
      toast.success('Copied to clipboard')
    } catch {
      toast.error('Could not copy')
    }
  }

  return (
    <div className="min-h-screen app-sticky-footer-wrapper bg-gradient-to-br from-emerald-50 via-background to-teal-50">
      <header className="border-b border-border/60 bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-10">
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between">
          <button onClick={backToLogin} className="flex items-center gap-2.5 hover:opacity-80 transition" aria-label={t('common.back')}>
            <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div className="text-left">
              <div className="font-semibold tracking-tight">{t('app.name')}</div>
              <div className="text-xs text-muted-foreground">{t('app.tagline')}</div>
            </div>
          </button>
          <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}>
            <Globe className="h-4 w-4 mr-1.5" />
            {t(`lang.${lang === 'en' ? 'hi' : 'en'}`)}
          </Button>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-md px-4 py-8 md:py-12 w-full">
        <Card className="shadow-lg border-border/60">
          <CardHeader>
            <CardTitle className="text-xl flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-primary" />
              {t('auth.forgot.title')}
            </CardTitle>
            <CardDescription>{t('auth.forgot.subtitle')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {result ? (
              <div className="space-y-3">
                <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-900">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>{t('auth.forgot.success')}</AlertTitle>
                  <AlertDescription>{result.message}</AlertDescription>
                </Alert>

                {result.resetToken && (
                  <>
                    <div className="space-y-1.5">
                      <Label className="flex items-center gap-1 text-xs"><KeyRound className="h-3 w-3" /> {t('auth.forgot.token')}</Label>
                      <div className="flex items-center gap-2">
                        <code className="block flex-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs font-mono break-all">
                          {result.resetToken}
                        </code>
                        <Button type="button" size="icon" variant="outline" onClick={copyToken} aria-label="Copy token">
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">{t('auth.forgot.tokenHint')}</p>
                    </div>
                    {result.resetUrl && (
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1 text-xs"><LinkIcon className="h-3 w-3" /> {t('auth.forgot.url')}</Label>
                        <code className="block rounded-md border border-border bg-muted/40 px-3 py-2 text-xs font-mono break-all">
                          {result.resetUrl}
                        </code>
                      </div>
                    )}
                    <Button type="button" className="w-full" onClick={() => setAuthView('reset')}>
                      {t('auth.reset.title')}
                    </Button>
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
                  <Label htmlFor="forgot-email" className="flex items-center gap-1">
                    <Mail className="h-3.5 w-3.5" /> {t('auth.forgot.email')}
                  </Label>
                  <Input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Mail className="h-4 w-4 mr-2" />}
                  {t('auth.forgot.submit')}
                </Button>
              </form>
            )}

            <div className="pt-3 border-t">
              <Button type="button" variant="ghost" className="w-full" onClick={backToLogin}>
                <ArrowLeft className="h-4 w-4 mr-1.5" />
                {t('auth.forgot.back')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>

      <footer className="border-t border-border/60 py-4 text-center text-xs text-muted-foreground mt-auto">
        {t('footer.made')} · <span className="font-medium">Swasth Network</span> · {new Date().getFullYear()}
      </footer>
    </div>
  )
}
