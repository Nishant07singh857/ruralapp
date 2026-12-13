'use client'

import * as React from 'react'
import { usePathname } from 'next/navigation'
import { Check, Globe, Type, Volume2 } from 'lucide-react'
import { useAppStore, type Lang } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import {
  ENABLED_LANGUAGES,
  LANG_CHOSEN_KEY,
  LANG_COVERAGE,
  formatNumber,
  languageInfo,
  type LanguageInfo,
} from '@/lib/i18n'
import { useLargeText } from '@/lib/offline/display-prefs'
import { api } from '@/lib/api-client'

// Zero-learning language picker (papa: "jo insan ko app nhi chalne aata
// hai unke liye hai"). Every language is a BIG tile: script glyph
// "picture" + native-script name in large type + a big speaker button
// that speaks the language name aloud (user-gesture initiated, so
// speechSynthesis is allowed). No reading of English required, no
// training: see your script, tap it, hear it confirmed.
// Touch targets: tiles >= 88px tall, speaker >= 56px, header button
// >= 48px (WCAG 2.5.8 / elderly motor control). Big text is ON by
// default app-wide (display-prefs) and toggleable right here.

/** Speak a language's own name in that language (gesture-initiated). */
export function speakLanguageName(info: LanguageInfo) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(info.nativeName)
    if (info.voiceLocale) utterance.lang = info.voiceLocale
    utterance.rate = 0.85
    const voice = window.speechSynthesis
      .getVoices()
      .find((v) => info.voiceLocale && v.lang.toLowerCase().startsWith(info.code))
    if (voice) utterance.voice = voice
    window.speechSynthesis.speak(utterance)
  } catch {
    // No TTS on this device: the tile tap still selects the language.
  }
}

export function chooseLanguage(code: Lang, setLang: (l: Lang) => void, announce = true) {
  try {
    localStorage.setItem(LANG_CHOSEN_KEY, code)
  } catch {
    // storage unavailable: store persist still remembers the choice
  }
  setLang(code)
  // Persist server-side when logged in (final-audit F1) so the choice
  // follows the user to a new device instead of going stale. Local UI
  // already switched; a failed PATCH must not block the picker.
  try {
    if (useAppStore.getState().session) {
      void api.patch('/profile', { preferredLanguage: code }).catch(() => {})
    }
  } catch {
    // store unavailable (SSR/tests): local choice still stands
  }
  const info = languageInfo(code)
  if (announce && info) speakLanguageName(info)
}

function LanguageTiles({
  current,
  onChoose,
  listenLabel,
}: {
  current: Lang
  onChoose: (code: Lang) => void
  listenLabel: string
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" role="listbox" aria-label="Language">
      {ENABLED_LANGUAGES.map((info) => {
        const selected = current === info.code
        const coverage = LANG_COVERAGE[info.code as Lang]
        return (
          <div
            key={info.code}
            dir={info.dir}
            className={cn(
              'flex min-h-[88px] items-stretch overflow-hidden rounded-2xl border-2 bg-card text-card-foreground',
              selected ? 'border-primary ring-2 ring-primary/40' : 'border-border',
            )}
          >
            <button
              type="button"
              role="option"
              aria-selected={selected}
              lang={info.bcp47}
              onClick={() => onChoose(info.code as Lang)}
              className="flex min-h-[88px] flex-1 flex-col items-center justify-center gap-1 px-2 py-3 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                aria-hidden="true"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-2xl font-bold text-primary"
              >
                {info.glyph}
              </span>
              <span className="text-2xl font-bold leading-tight">{info.nativeName}</span>
              <span className="flex items-center gap-1 text-xs text-muted-foreground" dir="ltr">
                {info.englishName}
                {coverage?.beta ? ' · Beta' : ''}
                {selected ? <Check className="h-4 w-4 text-primary" aria-hidden="true" /> : null}
              </span>
            </button>
            <button
              type="button"
              aria-label={`${listenLabel}: ${info.englishName}`}
              lang={info.bcp47}
              onClick={() => speakLanguageName(info)}
              className="flex min-w-14 items-center justify-center border-s border-border bg-muted/40 text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Volume2 className="h-7 w-7" aria-hidden="true" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

function BigTextRow() {
  const t = useT()
  const largeText = useLargeText()
  return (
    <button
      type="button"
      onClick={largeText.toggle}
      aria-pressed={largeText.enabled}
      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-muted/40 px-4 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center gap-3 text-lg font-semibold">
        <Type className="h-7 w-7 text-primary" aria-hidden="true" />
        {t('a11y.largeText')}
      </span>
      <span className={cn('text-lg font-bold', largeText.enabled ? 'text-primary' : 'text-muted-foreground')}>
        {largeText.enabled ? t('common.yes') : t('common.no')}
      </span>
    </button>
  )
}

function CoverageNote() {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const coverage = LANG_COVERAGE[lang]
  if (!coverage?.beta) return null
  return (
    <div className="space-y-1 text-sm text-muted-foreground">
      <p>
        {t('lang.coverage', {
          count: formatNumber(lang, coverage.translated),
          total: formatNumber(lang, coverage.total),
        })}
        {' · '}
        {t('lang.betaNote')}
      </p>
      {coverage.machineDraft ? <p>{t('lang.machineDraft')}</p> : null}
      <p>{t('lang.humanReview')}</p>
    </div>
  )
}

/**
 * Header language toggle: always visible at the top of every app screen
 * (mounted in topbar; AuthLanguageBar covers signed-out screens).
 * One tap opens the big-tile picker.
 */
export function LanguagePickerButton({ className }: { className?: string }) {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const setLang = useAppStore((s) => s.setLang)
  const [open, setOpen] = React.useState(false)
  const info = languageInfo(lang)

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className={cn('min-h-12 gap-1.5 px-2', className)}
        aria-label={t('lang.change')}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Globe className="h-5 w-5" aria-hidden="true" />
        <span className="text-base font-semibold" lang={info?.bcp47}>
          {info?.nativeName ?? 'हिन्दी'}
        </span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl">{t('lang.chooseTitle')}</DialogTitle>
            <DialogDescription className="text-base">{t('lang.chooseSubtitle')}</DialogDescription>
          </DialogHeader>
          <LanguageTiles
            current={lang}
            listenLabel={t('lang.listen')}
            onChoose={(code) => {
              chooseLanguage(code, setLang)
              setOpen(false)
            }}
          />
          <BigTextRow />
          <CoverageNote />
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Floating top toggle for signed-out screens (login / OTP / register). */
export function AuthLanguageBar() {
  const session = useAppStore((s) => s.session)
  const pathname = usePathname() ?? ''
  if (session) return null
  // /login + /register carry their own header language+voice toggles
  // (AuthHeader). Rendering this floating pill there duplicated the
  // language control and sat ON TOP of the voice toggle (live overlap
  // bug 2026-12-13) — suppress it on those routes only.
  if (pathname === '/login' || pathname === '/register') return null
  return (
    <div className="fixed end-2 top-2 z-40 rounded-full border border-border bg-background shadow-sm">
      <LanguagePickerButton />
    </div>
  )
}

/**
 * First-launch chooser: shown once, before any login, until the user
 * taps a language tile. Big native-script tiles + speaker buttons +
 * big-text toggle; choosing speaks the language name aloud as
 * confirmation. Choice persists (LANG_CHOSEN_KEY + zustand persist).
 */
export function FirstLaunchLanguageChooser() {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const setLang = useAppStore((s) => s.setLang)
  const [needed, setNeeded] = React.useState(false)

  React.useEffect(() => {
    try {
      setNeeded(!localStorage.getItem(LANG_CHOSEN_KEY))
    } catch {
      setNeeded(false)
    }
  }, [])

  if (!needed) return null

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-background"
      role="dialog"
      aria-modal="true"
      aria-label={t('lang.chooseTitle')}
    >
      <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center gap-5 px-4 py-8">
        <div className="text-center">
          <div
            aria-hidden="true"
            className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary"
          >
            <Globe className="h-9 w-9" />
          </div>
          <h1 className="text-3xl font-bold">{t('lang.chooseTitle')}</h1>
          <p className="mt-2 text-lg text-muted-foreground">{t('lang.chooseSubtitle')}</p>
          {/* The same instruction in a few major scripts, for whoever is
              holding the phone before any choice has been made. */}
          <p className="mt-3 text-xl font-semibold leading-relaxed">
            अपनी भाषा चुनें · আপনার ভাষা বেছে নিন · உங்கள் மொழியைத் தேர்ந்தெடுக்கவும் · మీ భాషను ఎంచుకోండి ·
            اپنی زبان منتخب کریں
          </p>
        </div>
        <LanguageTiles
          current={lang}
          listenLabel={t('lang.listen')}
          onChoose={(code) => {
            chooseLanguage(code, setLang)
            setNeeded(false)
          }}
        />
        <BigTextRow />
      </div>
    </div>
  )
}
