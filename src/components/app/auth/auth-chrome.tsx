'use client'
// Shared premium chrome for /login + /register (Premium UI v4 identity:
// neem canopy + haldi sun arc + arch + serif display, same family as
// home/header/footer). ONE header control row only — the floating
// AuthLanguageBar is suppressed on these routes (language-picker.tsx),
// so no duplicate language pill ever sits over the voice toggle.
// Layout rule (no-overlap): brand and toggles never share a squeezed
// row on small screens — toggles get their own full-width row below
// the brand under `sm`, and wrap instead of overflowing.
import Link from 'next/link'
import { HeartPulse, Phone } from 'lucide-react'
import { TopToggles } from '@/components/app/common/top-toggles'
import { useT } from '@/components/app/common/use-t'

export function AuthHeader() {
  const t = useT()
  return (
    <header className="sticky top-0 z-40 bg-[#0c3b4c] text-white shadow-[0_10px_36px_-18px_rgb(7_39_29/0.6)] shadow-[0_10px_36px_-18px_rgb(18_36_28/0.35)]">
      <div className="canopy">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-5 gap-y-0.5 px-3 py-1 text-[11px] font-semibold sm:justify-between sm:px-4 sm:py-1.5 sm:text-xs">
          <span className="hidden sm:inline">{t('pub.trust.licence')}</span>
          <span className="hidden md:inline">{t('pub.trust.voice')}</span>
          <a href="tel:112" className="inline-flex min-h-6 items-center gap-1 text-[#f2c14e]">
            <Phone className="h-3.5 w-3.5" aria-hidden />112 · {t('pub.trust.emergency')}
          </a>
        </div>
      </div>
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-2 sm:gap-x-3 sm:px-4 sm:py-2.5">
        <Link href="/" className="flex min-w-0 items-center gap-2.5" aria-label={t('pub.aria.home')}>
          <span className="arch-sm flex h-9 w-9 shrink-0 items-center justify-center bg-[#f2c14e] text-[#0c3b4c] shadow-[0_12px_24px_-10px_rgb(14_107_79/0.7)] sm:h-11 sm:w-11">
            <HeartPulse className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="display-serif block truncate text-lg font-bold sm:text-xl">{t('app.name')}</span>
            <span className="hidden truncate text-xs text-[#cfe0d6] md:block">{t('app.tagline')}</span>
          </span>
        </Link>
        {/* Same compact row as the brand on mobile: tagline hidden, brand
            truncates (min-w-0), toggles shrink — no squeeze/overlap. */}
        <div className="flex min-w-0 justify-end">
          <TopToggles compact />
        </div>
      </div>
    </header>
  )
}

export function AuthFooter() {
  const t = useT()
  return (
    <footer className="canopy sun-arc mt-auto overflow-hidden">
      <div className="relative z-10 mx-auto max-w-6xl px-4 pt-8">
        <p className="footer-word" aria-hidden>Swasth</p>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 py-4 pb-28 text-xs text-[#b9cec2] md:pb-6">
          <span>{t('footer.made')} · <span className="font-medium text-[#faf7f0]">Swasth Network</span> · {new Date().getFullYear()}</span>
          <a href="tel:112" className="inline-flex min-h-8 items-center gap-1 font-semibold text-[#f2c14e]">
            <Phone className="h-3.5 w-3.5" aria-hidden />112 · {t('pub.foot.emergency')}
          </a>
        </div>
      </div>
    </footer>
  )
}
