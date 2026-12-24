'use client'
// Papa final: bas ek option upar — Voice Operation toggle.
// ON = voice-first giant mic (phone chalana na aane walon ke liye).
// OFF = normal premium site/app navigation. Simple, one toggle only.
import * as React from 'react'
import { ShieldCheck } from 'lucide-react'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import dynamic from 'next/dynamic'

function VoiceSkeleton() {
  return (
    <div aria-hidden className="mx-auto flex min-h-64 max-w-3xl flex-col items-center justify-center gap-5 rounded-sheet bg-sw-card/60 px-6 py-10">
      <div className="sw-skeleton h-20 w-20 rounded-full" />
      <div className="sw-skeleton h-7 w-56 max-w-full rounded-full" />
      <div className="sw-skeleton h-5 w-72 max-w-full rounded-full" />
    </div>
  )
}

/**
 * Voice entry chunk with a bounded load (re-audit 2026-12-24): a
 * hanging/failed chunk used to leave skeleton bars forever. After
 * 10s (or on error) this shows an honest error + retry instead.
 */
function VoiceFirstEntryLazy() {
  const t = useT()
  const [Comp, setComp] = React.useState<React.ComponentType | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [nonce, setNonce] = React.useState(0)
  React.useEffect(() => {
    let cancelled = false
    setFailed(false)
    const timer = window.setTimeout(() => { if (!cancelled) setFailed(true) }, 10000)
    import('./voice-first-entry')
      .then((m) => { if (!cancelled) { window.clearTimeout(timer); setComp(() => m.VoiceFirstEntry) } })
      .catch(() => { if (!cancelled) { window.clearTimeout(timer); setFailed(true) } })
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [nonce])
  if (Comp) return <Comp />
  if (failed) {
    return (
      <div role="alert" className="mx-auto max-w-3xl rounded-sheet border border-sw-hairline bg-sw-card p-6 text-center text-base leading-relaxed text-sw-ink">
        <p>{t('pub.dir.error')}</p>
        <button
          type="button"
          onClick={() => setNonce((n) => n + 1)}
          className="pressable mt-4 inline-flex min-h-12 items-center rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
        >
          {t('common.retry')}
        </button>
      </div>
    )
  }
  return <VoiceSkeleton />
}
const InstallApp = dynamic(
  () => import('@/components/app/common/install-app').then((m) => m.InstallApp),
  { ssr: false },
)
import { useVoiceOperation } from '@/components/app/common/top-toggles'
import { useT } from '@/components/app/common/use-t'

export function VoiceToggleHome() {
  const [voiceOn] = useVoiceOperation()
  const t = useT()

  return (
    <div>
      {voiceOn ? (
        <>
          <VoiceFirstEntryLazy />
          <InstallApp />
        </>
      ) : (
        <div className="mx-auto max-w-3xl text-start text-sw-ink sm:text-center">
          <Sticker tone="lime">
            <ShieldCheck aria-hidden /> {t('pub.hero.badge')}
          </Sticker>
          <h2 className="sw-home-title mt-4 max-w-[16ch] text-[2rem] font-semibold leading-[1.12] tracking-[-0.015em] text-sw-forest sm:mx-auto sm:mt-5 sm:text-4xl sm:font-medium md:text-5xl">
            {t('pub.hero.title')}
          </h2>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-sw-muted sm:mx-auto sm:mt-4 sm:text-lg">
            {t('pub.hero.sub')}
          </p>
          <div className="mt-6 grid gap-3 min-[430px]:grid-cols-2 sm:mt-7 sm:flex sm:flex-wrap sm:justify-center">
            <ArrowButton href="/app/medicines" className="w-full justify-between sm:w-auto sm:justify-center">{t('pub.hero.search')}</ArrowButton>
            <ArrowButton href="/help" variant="outline" className="w-full justify-between sm:w-auto sm:justify-center">{t('pub.hero.how')}</ArrowButton>
          </div>
          <InstallApp />
        </div>
      )}
    </div>
  )
}
