'use client'

import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import {
  Loader2, HeartPulse, ArrowLeft, Lock, KeyRound, CheckCircle2, Globe, Eye, EyeOff,
} from 'lucide-react'

interface ResetResponse {
  ok: boolean
  session: { userId: string; role: string; name: string; email: string }
  user: { id: string; name: string; email: string; role: string }
}

export function ResetPasswordScreen() {
  const t = useT()
  const setSession = useAppStore((s) => s.setSession)
  const setAuthView = useAppStore((s) => s.setAuthView)
  const setLang = useAppStore((s) => s.setLang)
  const lang = useAppStore((s) => s.lang)

  const [token, setToken] = React.useState('')
  const [newPassword, setNewPassword] = React.useState('')
  const [confirmPassword, setConfirmPassword] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [showPw, setShowPw] = React.useState(false)

  // Read token from URL query string (when reset link clicked)
  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const q = url.searchParams.get('token')
    if (q) setToken(q)
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!token.trim()) {
      setError(t('auth.reset.token') + ' ' + t('common.required').toLowerCase())
      return
    }
    // Matches server validateNewPassword: 8+ chars, letter + number.
    if (newPassword.length < 8 || newPassword.length > 256 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setError(t('auth.reset.tooShort'))
      return
    }
    if (newPassword !== confirmPassword) {
      setError(t('auth.reset.mismatch'))
      return
    }
    setLoading(true)
    try {
      const res = await api.post<ResetResponse>('/auth/reset-password', {
        token: token.trim(),
        newPassword,
      })
      if (res.session) {
        setSession(res.session as any)
        toast.success(t('auth.reset.success'))
        // setSession already switches to default view for the role
      } else {
        toast.success(t('auth.reset.success'))
        setAuthView('login')
      }
    } catch (err: any) {
      setError(err?.message || 'Reset failed')
      toast.error(err?.message || 'Reset failed')
    } finally {
      setLoading(false)
    }
  }

  const backToLogin = () => setAuthView('login')

  return (
    <div className="min-h-dvh app-sticky-footer-wrapper bg-background">
      <header className="border-b border-border/60 bg-background sticky top-0 z-10">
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
              {t('auth.reset.title')}
            </CardTitle>
            <CardDescription>{t('auth.reset.subtitle')}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-3">
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="reset-token" className="flex items-center gap-1">
                  <KeyRound className="h-3.5 w-3.5" /> {t('auth.reset.token')}
                </Label>
                <Input
                  id="reset-token"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="paste-token-here"
                  autoComplete="off"
                  required
                />
                <p className="text-[13px] text-muted-foreground">{t('auth.reset.tokenHint')}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reset-newpw" className="flex items-center gap-1">
                  <Lock className="h-3.5 w-3.5" /> {t('auth.reset.newPassword')}
                </Label>
                <div className="relative">
                  <Input
                    id="reset-newpw"
                    type={showPw ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="••••••"
                    autoComplete="new-password"
                    required
                    className="pr-14"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-0.5 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
                  >
                    {showPw ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
                  </button>
                </div>
                <p className="text-[13px] text-muted-foreground">{t('auth.reset.passwordHint')}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reset-confirmpw" className="flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" /> {t('auth.reset.confirmPassword')}
                </Label>
                <Input
                  id="reset-confirmpw"
                  type={showPw ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••"
                  autoComplete="new-password"
                  required
                />
              </div>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <KeyRound className="h-4 w-4 mr-2" />}
                {t('auth.reset.submit')}
              </Button>
            </form>

            <div className="pt-3 mt-3 border-t">
              <Button type="button" variant="ghost" className="w-full" onClick={backToLogin}>
                <ArrowLeft className="h-4 w-4 mr-1.5" />
                {t('auth.reset.back')}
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
