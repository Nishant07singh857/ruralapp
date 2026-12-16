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
import { Eye, EyeOff, KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api-client'
import { performLogout } from '@/lib/client-session'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { AuthFooter, AuthHeader } from '@/components/app/auth/auth-chrome'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'

interface ChangePasswordResponse {
  ok: boolean
  mustChangePassword: boolean
  session: any
}

/** Client mirror of the server policy (src/lib/admin-create-user.ts). */
export function forcedPasswordProblem(
  current: string,
  next: string,
  confirm: string,
): 'tooShort' | 'weak' | 'unchanged' | 'mismatch' | null {
  if (next.length < 8) return 'tooShort'
  if (!/[A-Za-z]/.test(next) || !/\d/.test(next)) return 'weak'
  if (next === current) return 'unchanged'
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
}) {
  const [show, setShow] = React.useState(false)
  return (
    <div className="space-y-1.5">
      <Label htmlFor={props.id}>{props.label}</Label>
      <div className="relative">
        <Input
          id={props.id}
          type={show ? 'text' : 'password'}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          autoComplete={props.autoComplete}
          autoFocus={props.autoFocus}
          required
          className="min-h-12 pr-12 text-base"
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? props.hideLabel : props.showLabel}
          className="pressable absolute end-0.5 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground"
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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!current) {
      setError(t('auth.forcedPw.currentRequired'))
      return
    }
    const problem = forcedPasswordProblem(current, next, confirm)
    if (problem) {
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
      setError(known[err?.code] || err?.message || t('auth.forcedPw.failed'))
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    await performLogout() // FCM unregister + server logout + local wipe
  }

  return (
    <div className="theme-work flex min-h-dvh flex-col bg-background text-foreground">
      <AuthHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8">
        <p className="nadi-eyebrow flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4" aria-hidden /> {t('auth.forcedPw.eyebrow')}
        </p>
        <h1 className="mt-2 text-4xl font-medium tracking-tight">{t('auth.forcedPw.title')}</h1>
        <div className="nadi-rekha mt-4" aria-hidden />
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          {session?.name ? `${t('auth.forcedPw.welcome', { name: session.name })} ` : ''}
          {t('auth.forcedPw.subtitle')}
        </p>

        <form
          onSubmit={submit}
          className="mt-6 space-y-4 rounded-[1.75rem] border border-border bg-card p-5 sm:p-6"
        >
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <PasswordField
            id="forced-current"
            label={t('auth.forcedPw.current')}
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
            showLabel={t('auth.forcedPw.show')}
            hideLabel={t('auth.forcedPw.hide')}
            autoFocus
          />
          <PasswordField
            id="forced-new"
            label={t('auth.forcedPw.new')}
            value={next}
            onChange={setNext}
            autoComplete="new-password"
            showLabel={t('auth.forcedPw.show')}
            hideLabel={t('auth.forcedPw.hide')}
          />
          <p className="-mt-2 text-sm text-muted-foreground">{t('auth.forcedPw.rule')}</p>
          <PasswordField
            id="forced-confirm"
            label={t('auth.forcedPw.confirm')}
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            showLabel={t('auth.forcedPw.show')}
            hideLabel={t('auth.forcedPw.hide')}
          />
          <Button type="submit" disabled={busy} className="min-h-12 w-full rounded-full text-base font-semibold">
            {busy
              ? <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />
              : <KeyRound className="mr-2 h-5 w-5" aria-hidden />}
            {busy ? t('auth.forcedPw.submitting') : t('auth.forcedPw.submit')}
          </Button>
        </form>

        <button
          type="button"
          onClick={logout}
          className="pressable mx-auto mt-5 inline-flex min-h-12 items-center gap-1.5 rounded-full px-4 text-base font-medium text-muted-foreground transition hover:text-foreground"
        >
          <LogOut className="h-4 w-4" aria-hidden /> {t('common.logout')}
        </button>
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
