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
  Loader2, ArrowLeft, Lock, KeyRound, Check, CheckCircle2, Eye, EyeOff,
} from 'lucide-react'
import { AuthCardHead, AuthFooter, AuthHeader, AuthLegalLine, AuthSidePanel, useAuthTitle, authCardCls, authMainCls, AuthBackdrop, PasswordStrength, authInputCls, authPrimaryCls, authPageCls } from '@/components/app/auth/auth-chrome'
import { friendlyError } from '@/lib/friendly-error'
import { isPasswordPolicyOk } from '@/lib/password-policy'

interface ResetResponse {
  ok: boolean
  session: { userId: string; role: string; name: string; email: string }
  user: { id: string; name: string; email: string; role: string; preferredLanguage?: string }
}

export function ResetPasswordScreen() {
  const t = useT()
  const setSession = useAppStore((s) => s.setSession)
  const setAuthView = useAppStore((s) => s.setAuthView)
  useAuthTitle(t('auth.reset.title'))

  const [token, setToken] = React.useState('')
  const [fromLink, setFromLink] = React.useState(false)
  const [newPassword, setNewPassword] = React.useState('')
  const [confirmPassword, setConfirmPassword] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [invalidField, setInvalidField] = React.useState<'token' | 'newpw' | 'confirm' | null>(null)
  const [showPw, setShowPw] = React.useState(false)
  const [showConfirmPw, setShowConfirmPw] = React.useState(false)

  // Read token from URL query string (when reset link clicked)
  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const q = url.searchParams.get('token')
    if (q) {
      setToken(q)
      setFromLink(true)
      // Token must not live on in history/screenshots/shared links.
      url.searchParams.delete('token')
      window.history.replaceState(null, '', url.pathname + url.search + url.hash)
      // Link carried the code: go straight to the new password.
      window.setTimeout(() => document.getElementById('reset-newpw')?.focus(), 50)
    }
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setInvalidField(null)
    if (!token.trim()) {
      setInvalidField('token')
      document.getElementById('reset-token')?.focus()
      setError(t('auth.reset.token') + ' ' + t('common.required').toLowerCase())
      return
    }
    // Unified policy (src/lib/password-policy.ts): 8+ chars, letter + number.
    if (!isPasswordPolicyOk(newPassword)) {
      setInvalidField('newpw')
      document.getElementById('reset-newpw')?.focus()
      setError(t('auth.reset.tooShort'))
      return
    }
    if (newPassword !== confirmPassword) {
      setInvalidField('confirm')
      document.getElementById('reset-confirmpw')?.focus()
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
        setSession({ ...res.session, preferredLanguage: res.user?.preferredLanguage } as any)
        toast.success(t('auth.reset.success'))
        // setSession already switches to default view for the role
      } else {
        toast.success(t('auth.reset.success'))
        setAuthView('login')
      }
    } catch (err: any) {
      setError(friendlyError(err, 'Reset failed'))
      toast.error(friendlyError(err, 'Reset failed'))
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
          <AuthCardHead title={t('auth.reset.title')} subtitle={t('auth.reset.subtitle')} />
          <div>
            <form onSubmit={submit} noValidate className="space-y-3">
              {error && (
                <Alert variant="destructive" id="reset-error">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              {fromLink ? (
                // The emailed link carried the code — never ask the
                // user to paste jargon back at us (re-audit).
                <p role="status" className="flex items-start gap-2.5 rounded-card bg-sw-mint/70 px-4 py-3 text-base font-semibold leading-relaxed text-sw-forest dark:bg-white/10">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                  {t('auth.reset.linkReady')}
                </p>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="reset-token" className="flex items-center gap-1.5 text-sm font-bold text-sw-forest">
                    <KeyRound className="h-3.5 w-3.5" aria-hidden /> {t('auth.reset.token')} <span aria-hidden className="text-sw-olive">*</span>
                  </Label>
                  <Input
                    id="reset-token"
                    type="password"
                    value={token}
                    onChange={(e) => { const v = e.target.value.trim(); const m = v.match(/[?&]token=([^&\s]+)/); setToken(m ? decodeURIComponent(m[1]) : v); if (invalidField === 'token') { setInvalidField(null); setError(null) } }}
                    placeholder={(() => { const v = t('auth.reset.tokenPlaceholder'); return v === 'auth.reset.tokenPlaceholder' ? 'Paste reset link or code' : v })()}
                    className={`${authInputCls} font-mono text-base`}
                    autoComplete="off"
                    required
                    aria-invalid={invalidField === 'token' ? true : undefined}
                    aria-describedby={`reset-token-hint${invalidField === 'token' ? ' reset-error' : ''}`}
                  />
                  <p id="reset-token-hint" className="text-sm leading-relaxed text-sw-muted">
                    {t('auth.reset.tokenHint')}{' '}
                    {(() => { const v = t('auth.reset.tokenPaste'); return v === 'auth.reset.tokenPaste' ? 'You can paste the whole reset link from your email here — we will pick the code out of it. The link works only once and expires, so request a new one below if it fails.' : v })()}
                  </p>
                  <button type="button" onClick={() => setAuthView('forgot')} className="pressable inline-flex min-h-12 items-center rounded-full px-2 text-base font-semibold text-sw-forest underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                    {t('auth.reset.newLink')}
                  </button>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="reset-newpw" className="flex items-center gap-1.5 text-sm font-bold text-sw-forest">
                  <Lock className="h-3.5 w-3.5" aria-hidden /> {t('auth.reset.newPassword')} <span aria-hidden className="text-sw-olive">*</span>
                </Label>
                <div className="relative">
                  <Input
                    id="reset-newpw"
                    type={showPw ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => { setNewPassword(e.target.value); if (invalidField === 'newpw') { setInvalidField(null); setError(null) } }}
                    placeholder="••••••"
                    autoComplete="new-password"
                    required
                    aria-invalid={invalidField === 'newpw' ? true : undefined}
                    aria-describedby={`reset-pw-hint${invalidField === 'newpw' ? ' reset-error' : ''}`}
                    className={`${authInputCls} pe-14`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    aria-label={showPw ? t('pubv2.hidePassword') : t('pubv2.showPassword')}
                    className="pressable absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none transition hover:bg-sw-mint hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                  >
                    {showPw ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
                  </button>
                </div>
                <PasswordStrength password={newPassword} />
                <p id="reset-pw-hint" className="text-sm leading-relaxed text-sw-muted">{t('auth.reset.passwordHint')}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reset-confirmpw" className="flex items-center gap-1.5 text-sm font-bold text-sw-forest">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> {t('auth.reset.confirmPassword')} <span aria-hidden className="text-sw-olive">*</span>
                </Label>
                <div className="relative">
                  <Input
                    id="reset-confirmpw"
                    type={showConfirmPw ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => { setConfirmPassword(e.target.value); if (invalidField === 'confirm') { setInvalidField(null); setError(null) } }}
                    placeholder="••••••"
                    autoComplete="new-password"
                    required
                    aria-invalid={invalidField === 'confirm' ? true : undefined}
                    aria-describedby={invalidField === 'confirm' ? 'reset-error' : undefined}
                    className={`${authInputCls} pe-14`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((s) => !s)}
                    aria-label={showConfirmPw ? t('pubv2.hidePassword') : t('pubv2.showPassword')}
                    className="pressable absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none transition hover:bg-sw-mint hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                  >
                    {showConfirmPw ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
                  </button>
                </div>
                {confirmPassword ? (
                  newPassword === confirmPassword ? (
                    <p className="flex items-center gap-1.5 text-base font-semibold text-sw-olive" role="status">
                      <Check className="h-5 w-5 shrink-0" aria-hidden /> {t('auth6.pw.match')}
                    </p>
                  ) : (
                    <p className="text-base font-semibold text-destructive" role="status">{t('auth.reset.mismatch')}</p>
                  )
                ) : null}
              </div>

              <button type="submit" disabled={loading} aria-busy={loading || undefined} className={authPrimaryCls}>
                {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <KeyRound className="h-5 w-5" aria-hidden />}
                {t('auth.reset.submit')}
              </button>
            </form>

            <AuthLegalLine className="mt-3" />
            <div className="mt-3 border-t border-white/60 pt-3">
              <button type="button" onClick={backToLogin} className="pressable flex min-h-12 w-full items-center justify-center rounded-full px-4 text-base font-semibold text-sw-forest outline-none transition duration-200 ease-out hover:bg-white/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                <ArrowLeft className="me-1.5 h-5 w-5 rtl:rotate-180" aria-hidden />
                {t('auth.reset.back')}
              </button>
            </div>
          </div>
        </div>
        <AuthSidePanel variant="reset" />
      </main>

      <AuthFooter />
    </div>
  )
}
