'use client'

// Pharmacy Settings — big-company pattern: policies/legal live ONLY
// here, not as a card/footer on the dashboard or panel surfaces.
import * as React from 'react'
import { useAppStore, type LegalPage } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LegalLink } from '@/components/app/common/legal'
import { PanelHead } from './ui'
import { LanguageMenu } from '@/components/app/common/language-menu'
import { usePhLargeText, writePhLargeText } from './pharmacy-utils'
import {
  FileText, Lock, RotateCcw, Truck, Eye, Cookie, Scale,
  ShieldCheck, ShieldAlert, Sun, Moon, ChevronRight, Settings as SettingsIcon,
  Globe, Type,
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

export function PhSettings() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const dark = theme === 'dark'
  const largeText = usePhLargeText()
  const initials = session?.name.trim().split(/\s+/).map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'S'

  return (
    <div className="ph-sec min-w-0 space-y-4 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead eyebrow={t('app.name')} title={t('common.settings')} />

      {/* Account */}
      <section aria-label={t('common.profile')} className="rounded-[16px] bg-white p-4 shadow-[0_1px_3px_rgb(11_59_54/0.08)] dark:bg-[#0e2f28] dark:shadow-none">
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

      {/* Appearance */}
      <section aria-label={dark ? t('theme.night') : t('theme.day')} className="rounded-[16px] bg-white p-2 shadow-[0_1px_3px_rgb(11_59_54/0.08)] dark:bg-[#0e2f28] dark:shadow-none">
        <button
          type="button"
          aria-pressed={dark}
          onClick={() => setTheme(dark ? 'light' : 'dark')}
          className="flex min-h-12 w-full items-center gap-3 rounded-[12px] px-3 text-start text-[14px] font-medium outline-none transition-colors duration-150 hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:bg-white/10"
        >
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime">
            {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
          </span>
          <span className="min-w-0 flex-1">{dark ? t('theme.day') : t('theme.night')}</span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-sw-muted rtl:-scale-x-100" />
        </button>
        {/* Language: same selector/persistence as the topbar (explicit
            choice only — default stays English). */}
        <div className="flex min-h-12 w-full items-center gap-3 rounded-[12px] px-3 text-[14px] font-medium">
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime">
            <Globe className="size-[18px]" />
          </span>
          <span className="min-w-0 flex-1">{t('profile.language')}</span>
          <LanguageMenu />
        </div>
        {/* Large text: pharmacy panel only, opt-in. */}
        <button
          type="button"
          aria-pressed={largeText}
          onClick={() => writePhLargeText(!largeText)}
          className="flex min-h-12 w-full items-center gap-3 rounded-[12px] px-3 text-start text-[14px] font-medium outline-none transition-colors duration-150 hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:bg-white/10"
        >
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime">
            <Type className="size-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block leading-tight">{t('pharmv8.largeText')}</span>
            <span className="block text-[12px] font-normal leading-tight text-sw-muted">{t('pharmv8.largeTextHint')}</span>
          </span>
          <span
            aria-hidden
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${largeText ? 'bg-[var(--sw-forest)] dark:bg-sw-lime' : 'bg-sw-sage dark:bg-white/15'}`}
          >
            <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all duration-150 ${largeText ? 'start-[22px]' : 'start-0.5'}`} />
          </span>
        </button>
      </section>

      {/* Policies — only here */}
      <section aria-label={t('footer.privacy')} className="rounded-[16px] bg-white p-2 shadow-[0_1px_3px_rgb(11_59_54/0.08)] dark:bg-[#0e2f28] dark:shadow-none">
        <h2 className="flex items-center gap-2 px-3 pb-1 pt-3 text-[13px] font-semibold text-sw-ink dark:text-sw-cream">
          <SettingsIcon aria-hidden className="size-4" />
          {t('common.settings')}
        </h2>
        <ul className="divide-y divide-sw-hairline dark:divide-white/10 [&_button]:w-full">
          {POLICIES.map(({ page, labelKey, icon: Icon }) => (
            <li key={page}>
              <LegalLink page={page}>
                <span className="flex w-full items-center gap-3 px-3 text-[14px] font-medium text-sw-ink dark:text-sw-cream">
                  <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime">
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-start">{t(labelKey)}</span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-sw-muted rtl:-scale-x-100" />
                </span>
              </LegalLink>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
