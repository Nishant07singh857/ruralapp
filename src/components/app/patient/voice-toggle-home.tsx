'use client'
// Papa final: bas ek option upar — Voice Operation toggle.
// ON = voice-first giant mic (phone chalana na aane walon ke liye).
// OFF = normal premium site/app navigation. Simple, one toggle only.
import * as React from 'react'
import { ShieldCheck } from 'lucide-react'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import dynamic from 'next/dynamic'

const VoiceFirstEntry = dynamic(
  () => import('./voice-first-entry').then((m) => m.VoiceFirstEntry),
  {
    ssr: false,
    loading: () => <div aria-hidden className="mx-auto min-h-64 max-w-3xl rounded-sheet bg-sw-card/60" />,
  },
)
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
          <VoiceFirstEntry />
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
