'use client'

// Visible beta-language notice (re-audit 7): beta packs translate a
// core subset and the rest of the page renders in Hindi, so that
// fact must be on the page itself — not only inside the language
// menu a low-literacy user may never open. Shown on public + auth
// chrome whenever the chosen language is beta; the notice text is in
// the chosen language (tagged lang/dir, so Urdu reads rtl inside an
// otherwise Hindi/ltr page) followed by the same note in Hindi, the
// language most of the page is actually in.
import { useEffectiveLang, useT } from '@/components/app/common/use-t'
import { bcp47ForLang, dirForLang, isBetaLang } from '@/lib/i18n/registry'

export function BetaNotice({ className = '' }: { className?: string }) {
  const lang = useEffectiveLang()
  const t = useT()
  if (!isBetaLang(lang)) return null
  return (
    <p
      role="note"
      className={`flex min-h-9 flex-wrap items-center justify-center gap-x-2 border-b border-sw-hairline bg-sw-mint px-5 py-1.5 text-center text-sm font-semibold leading-snug text-sw-forest dark:bg-white/5 dark:text-sw-cream ${className}`}
    >
      <span lang={bcp47ForLang(lang)} dir={dirForLang(lang)} className="block sm:inline">
        {t('lang.betaNote')}
      </span>
      <span aria-hidden className="hidden sm:inline">{' · '}</span>
      <span lang="hi-IN" className="block sm:inline">बीटा — कुछ पाठ हिंदी में दिख सकता है</span>
    </p>
  )
}
