'use client'
// Forced password change — first login of an admin-created ID.
// The account starts on a temporary password the admin also knows, so the
// dashboard stays gated behind this screen until the user sets their own
// password (POST /api/v1/auth/change-password clears mustChangePassword
// server-side; APIs are blocked server-side too — proxy + getSession).
// Gate source of truth: session.mustChangePassword claim (login/universal
// responses carry it; api-client also flips it on a MUST_CHANGE_PASSWORD
// 403 so a stale persisted session still lands here, never on a dashboard).
import * as React from 'react'
import { Check, Eye, EyeOff, KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api-client'
import { performLogout } from '@/lib/client-session'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { AuthBackdrop, AuthCardHead, AuthFooter, AuthHeader, PasswordStrength, authInputCls, authPrimaryCls, authPageCls } from '@/components/app/auth/auth-chrome'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { friendlyError } from '@/lib/friendly-error'
import { validatePasswordPolicy } from '@/lib/password-policy'

interface ChangePasswordResponse {
  ok: boolean
  mustChangePassword: boolean
  session: any
}

/** Client check = the shared server policy (src/lib/password-policy.ts). */
export function forcedPasswordProblem(
  current: string,
  next: string,
  confirm: string,
): 'tooShort' | 'weak' | 'unchanged' | 'mismatch' | null {
  const verdict = validatePasswordPolicy(next, current)
  if (!verdict.ok) {
    if (verdict.code === 'PASSWORD_TOO_SHORT' || verdict.code === 'PASSWORD_TOO_LONG') return 'tooShort'
    if (verdict.code === 'PASSWORD_UNCHANGED') return 'unchanged'
    return 'weak'
  }
  if (next !== confirm) return 'mismatch'
  return null
}

function PasswordField(props: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  autoComplete: string
  showLabel: string
  hideLabel: string
  autoFocus?: boolean
  invalid?: boolean
  describedBy?: string
}) {
  const [show, setShow] = React.useState(false)
  return (
    <div className="space-y-2">
      <Label htmlFor={props.id} className="text-base font-bold text-sw-forest">{props.label}</Label>
      <div className="relative">
        <Input
          id={props.id}
          type={show ? 'text' : 'password'}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          autoComplete={props.autoComplete}
          autoFocus={props.autoFocus}
          aria-invalid={props.invalid ? true : undefined}
          aria-describedby={props.describedBy}
          required
          className={`${authInputCls} pe-14`}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? props.hideLabel : props.showLabel}
          className="pressable absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted outline-none transition hover:bg-sw-mint hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
        >
          {show ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
        </button>
      </div>
    </div>
  )
}

export function ForcedPasswordChangeScreen() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setSession = useAppStore((s) => s.setSession)
  const [current, setCurrent] = React.useState('')
  const [next, setNext] = React.useState('')
  const [confirm, setConfirm] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [invalidField, setInvalidField] = React.useState<'current' | 'new' | 'confirm' | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setInvalidField(null)
    if (!current) {
      setInvalidField('current')
      setError(t('auth.forcedPw.currentRequired'))
      return
    }
    const problem = forcedPasswordProblem(current, next, confirm)
    if (problem) {
      setInvalidField(problem === 'mismatch' ? 'confirm' : 'new')
      setError(t(`auth.forcedPw.${problem}`))
      return
    }
    setBusy(true)
    try {
      const res = await api.post<ChangePasswordResponse>('/auth/change-password', {
        currentPassword: current,
        newPassword: next,
      })
      toast.success(t('auth.forcedPw.success'))
      // Fresh session (flag cleared) — setSession lands in the role home.
      if (res.session) setSession({ ...res.session, mustChangePassword: false })
    } catch (err: any) {
      const known: Record<string, string> = {
        CURRENT_PASSWORD_WRONG: t('auth.forcedPw.wrongCurrent'),
        PASSWORD_TOO_SHORT: t('auth.forcedPw.tooShort'),
        PASSWORD_TOO_WEAK: t('auth.forcedPw.weak'),
        PASSWORD_UNCHANGED: t('auth.forcedPw.unchanged'),
      }
      if (err?.code === 'CURRENT_PASSWORD_WRONG') setInvalidField('current')
      setError(known[err?.code] || friendlyError(err, t('auth.forcedPw.failed')))
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    await performLogout() // FCM unregister + server logout + local wipe
  }

  const rules = [
    { ok: next.length >= 8, label: t('auth6.pw.rule8') },
    { ok: /[A-Za-z]/.test(next) && /\d/.test(next), label: t('auth6.pw.ruleMix') },
    { ok: next.length > 0 && next !== current, label: t('auth6.pw.ruleDiff') },
    { ok: confirm.length > 0 && next === confirm, label: t('auth6.pw.ruleMatch') },
  ]
  return (
    <div className={authPageCls}>
      <AuthBackdrop />
      <AuthHeader />
      <main id="main-content" tabIndex={-1} className="relative z-10 outline-none mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6 pb-28 sm:py-10">
        <div className="auth-card auth-glass w-full rounded-sheet border border-white/90 bg-white/75 p-6 shadow-[0_24px_60px_-32px_rgba(16,32,27,0.35)] backdrop-blur-xl sm:p-6">
          <p className="mb-4 flex justify-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-mint px-4 py-2 text-sm font-bold text-sw-forest">
              <ShieldCheck className="h-4 w-4" aria-hidden /> {t('auth.forcedPw.eyebrow')}
            </span>
          </p>
          <AuthCardHead
            title={t('auth.forcedPw.title')}
            subtitle={`${session?.name ? `${t('auth.forcedPw.welcome', { name: session.name })} ` : ''}${t('auth.forcedPw.subtitle')}`}
          />
          <form onSubmit={submit} className="space-y-4">
            {error && (
              <Alert variant="destructive" id="forced-error">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <PasswordField
              id="forced-current"
              invalid={invalidField === 'current'}
              describedBy={invalidField === 'current' ? 'forced-error' : undefined}
              label={t('auth.forcedPw.current')}
              value={current}
              onChange={setCurrent}
              autoComplete="current-password"
              showLabel={t('auth.forcedPw.show')}
              hideLabel={t('auth.forcedPw.hide')}
              autoFocus
            />
            <div>
              <PasswordField
                id="forced-new"
                invalid={invalidField === 'new'}
                describedBy={invalidField === 'new' ? 'forced-error' : undefined}
                label={t('auth.forcedPw.new')}
                value={next}
                onChange={setNext}
                autoComplete="new-password"
                showLabel={t('auth.forcedPw.show')}
                hideLabel={t('auth.forcedPw.hide')}
              />
              <PasswordStrength password={next} />
            </div>
            <ul className="grid grid-cols-1 gap-1.5 rounded-card bg-white/70 dark:bg-white/10 px-4 py-3.5 min-[430px]:grid-cols-2" aria-label={t('auth.forcedPw.rule')}>
              {rules.map((r) => (
                <li key={r.label} className={`flex items-center gap-2 text-sm font-semibold leading-snug transition-colors duration-200 ${r.ok ? 'text-sw-forest' : 'text-sw-muted'}`}>
                  <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition duration-200 ${r.ok ? 'bg-sw-forest text-sw-lime' : 'bg-sw-hairline/70 text-transparent'}`}>
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  {r.label}
                </li>
              ))}
            </ul>
            <PasswordField
              id="forced-confirm"
              invalid={invalidField === 'confirm'}
              describedBy={invalidField === 'confirm' ? 'forced-error' : undefined}
              label={t('auth.forcedPw.confirm')}
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
              showLabel={t('auth.forcedPw.show')}
              hideLabel={t('auth.forcedPw.hide')}
            />
            <button type="submit" disabled={busy} aria-busy={busy || undefined} className={authPrimaryCls}>
              {busy
                ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                : <KeyRound className="h-5 w-5" aria-hidden />}
              {busy ? t('auth.forcedPw.submitting') : t('auth.forcedPw.submit')}
            </button>
          </form>
          <button
            type="button"
            onClick={logout}
            className="pressable mx-auto mt-5 flex min-h-12 items-center gap-1.5 rounded-full px-4 text-base font-semibold text-sw-muted outline-none transition hover:bg-white/70 dark:bg-white/10 hover:text-sw-ink focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            <LogOut className="h-4 w-4" aria-hidden /> {t('common.logout')}
          </button>
        </div>
      </main>
      <AuthFooter />
    </div>
  )
}

/**
 * Dashboard gate: while the signed-in identity is still on its temporary
 * password, render the forced-change screen instead of the app shell.
 * AppShell exempts forgot/reset routes (reset also clears the flag).
 */
export function ForcedPasswordGate({ children }: { children: React.ReactNode }) {
  const mustChange = useAppStore((s) => Boolean((s.session as any)?.mustChangePassword))
  if (mustChange) return <ForcedPasswordChangeScreen />
  return <>{children}</>
}
