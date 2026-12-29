'use client'

// Shared panel Settings (all roles, pharmacy pattern): account,
// appearance (theme/language/large-text) and policies/legal live ONLY
// here — no policy card/footer on panel surfaces.
import * as React from 'react'
import { useAppStore, type LegalPage } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LegalLink } from '@/components/app/common/legal'
import { LanguageMenu } from '@/components/app/common/language-menu'
import { useLargeText } from '@/lib/offline/display-prefs'
import { useAshaPanelEnabled } from '@/components/app/common/panel-config'
import { toast } from 'sonner'
import { performLogout } from '@/lib/client-session'
import { friendlyError } from '@/lib/friendly-error'
import {
  FileText, Lock, RotateCcw, Truck, Eye, Cookie, Scale,
  ShieldCheck, ShieldAlert, Sun, Moon, ChevronRight,
  Settings as SettingsIcon, Globe, Type, Loader2, LogOut,
} from 'lucide-react'

const POLICIES: { page: LegalPage; labelKey: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { page: 'privacy', labelKey: 'footer.privacy', icon: FileText },
  { page: 'terms', labelKey: 'footer.terms', icon: FileText },
  { page: 'refund', labelKey: 'footer.refund', icon: RotateCcw },
  { page: 'shipping', labelKey: 'footer.shipping', icon: Truck },
  { page: 'disclaimer', labelKey: 'footer.disclaimer', icon: Lock },
  { page: 'accessibility', labelKey: 'footer.accessibility', icon: Eye },
  { page: 'cookie', labelKey: 'footer.cookie', icon: Cookie },
  { page: 'acceptable-use', labelKey: 'footer.acceptableUse', icon: Scale },
  { page: 'security', labelKey: 'footer.security', icon: ShieldCheck },
  { page: 'responsible-disclosure', labelKey: 'footer.disclosure', icon: ShieldAlert },
]

const card = 'rounded-[16px] bg-white p-2 shadow-[0_1px_3px_rgb(11_59_54/0.08)] dark:bg-[#0e2f28] dark:shadow-none'
const row = 'flex min-h-12 w-full items-center gap-3 rounded-[12px] px-3 text-start text-[14px] font-medium outline-none transition-colors duration-150 hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:bg-white/10'
const chip = 'flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime'

export function PanelSettings() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const dark = theme === 'dark'
  const largeText = useLargeText()
  const ashaPanel = useAshaPanelEnabled()
  // ASHA toggle pending guard (playbook 10.1): server jawab aane tak
  // dohra tap band — warna do ulta request race karte the. setEnabled
  // optimistic hai aur galti par rollback karta hai; pending ke dauran
  // button disabled + spinner, aria-pressed asal value hi dikhata hai.
  const [ashaPending, setAshaPending] = React.useState(false)
  const toggleAshaPanel = async () => {
    if (ashaPending || !ashaPanel.loaded) return
    setAshaPending(true)
    try {
      await ashaPanel.setEnabled(!ashaPanel.enabled)
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setAshaPending(false)
    }
  }
  const [loggingOut, setLoggingOut] = React.useState(false)
  const logout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    try { await performLogout() } finally { setLoggingOut(false) }
  }
  const isAdmin = session?.role === 'ADMIN' || session?.role === 'SUPER_ADMIN'
  const initials = session?.name.trim().split(/\s+/).map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'S'

  return (
    <div className="ph-sec min-w-0 space-y-4 pb-10 text-sw-ink dark:text-sw-cream">
      <header>
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-sw-muted">{t('app.name')}</p>
        <h1>{t('common.settings')}</h1>
      </header>

      <section aria-label={t('common.profile')} className={`${card} p-4`}>
        <div className="flex items-center gap-3">
          <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-[15px] font-bold text-sw-forest dark:bg-white/10 dark:text-sw-lime">
            {initials}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold leading-tight">{session?.name}</span>
            {session ? (
              <span className="block truncate text-[12px] capitalize leading-tight text-sw-muted">{t(`role.${session.role}`)}</span>
            ) : null}
          </span>
        </div>
      </section>

      <section aria-label={t('common.settings')} className={card}>
        <button type="button" aria-pressed={dark} onClick={() => setTheme(dark ? 'light' : 'dark')} className={row}>
          <span aria-hidden className={chip}>{dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}</span>
          <span className="min-w-0 flex-1">{dark ? t('theme.day') : t('theme.night')}</span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-sw-muted rtl:-scale-x-100" />
        </button>
        <div className="flex min-h-12 w-full items-center gap-3 rounded-[12px] px-3 text-[14px] font-medium">
          <span aria-hidden className={chip}><Globe className="size-[18px]" /></span>
          <span className="min-w-0 flex-1">{t('profile.language')}</span>
          <LanguageMenu />
        </div>
        <button type="button" aria-pressed={largeText.enabled} onClick={largeText.toggle} className={row}>
          <span aria-hidden className={chip}><Type className="size-[18px]" /></span>
          <span className="min-w-0 flex-1">{t('a11y.largeText')}</span>
          <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${largeText.enabled ? 'bg-sw-forest dark:bg-sw-lime' : 'bg-sw-sage dark:bg-white/15'}`}>
            <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all duration-150 ${largeText.enabled ? 'start-[22px]' : 'start-0.5'}`} />
          </span>
        </button>
      </section>

      {isAdmin ? (
        <section aria-label="ASHA panel" className={card}>
          <button
            type="button"
            aria-pressed={ashaPanel.enabled}
            aria-busy={ashaPending || undefined}
            disabled={ashaPending || !ashaPanel.loaded}
            onClick={() => { void toggleAshaPanel() }}
            className={`${row} disabled:cursor-wait disabled:opacity-70`}
          >
            <span aria-hidden className={chip}>{ashaPending ? <Loader2 className="size-[18px] animate-spin" /> : <ShieldCheck className="size-[18px]" />}</span>
            <span className="min-w-0 flex-1">
              <span className="block leading-tight">ASHA panel</span>
              <span className="block text-[12px] font-normal leading-tight text-sw-muted">
                {ashaPanel.enabled ? 'On — ASHA login aur panel chalu hai' : 'Off — ASHA panel band hai, data surakshit hai'}
              </span>
            </span>
            <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${ashaPanel.enabled ? 'bg-sw-forest dark:bg-sw-lime' : 'bg-sw-sage dark:bg-white/15'}`}>
              <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all duration-150 ${ashaPanel.enabled ? 'start-[22px]' : 'start-0.5'}`} />
            </span>
          </button>
        </section>
      ) : null}

      <section aria-label={t('footer.privacy')} className={card}>
        <h2 className="flex items-center gap-2 px-3 pb-1 pt-3 text-[13px] font-semibold">
          <SettingsIcon aria-hidden className="size-4" />
          {t('common.settings')}
        </h2>
        <ul className="divide-y divide-sw-hairline dark:divide-white/10 [&_button]:w-full">
          {POLICIES.map(({ page, labelKey, icon: Icon }) => (
            <li key={page}>
              <LegalLink page={page}>
                <span className="flex w-full items-center gap-3 px-3 text-[14px] font-medium">
                  <span aria-hidden className={chip}><Icon className="size-[18px]" /></span>
                  <span className="min-w-0 flex-1 truncate text-start">{t(labelKey)}</span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-sw-muted rtl:-scale-x-100" />
                </span>
              </LegalLink>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label={t('common.logout')} className={card}>
        <button type="button" onClick={() => { void logout() }} disabled={loggingOut} aria-busy={loggingOut || undefined} className={`${row} font-semibold text-destructive disabled:cursor-wait disabled:opacity-70`}>
          <span aria-hidden className={chip}>{loggingOut ? <Loader2 className="size-[18px] animate-spin" /> : <LogOut className="size-[18px]" />}</span>
          <span className="min-w-0 flex-1">{t('common.logout')}</span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-sw-muted rtl:-scale-x-100" />
        </button>
      </section>
    </div>
  )
}
