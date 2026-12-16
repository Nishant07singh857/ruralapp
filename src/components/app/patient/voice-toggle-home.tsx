'use client'
// Papa final: bas ek option upar — Voice Operation toggle.
// ON = voice-first giant mic (phone chalana na aane walon ke liye).
// OFF = normal premium site/app navigation. Simple, one toggle only.
import * as React from 'react'
import { ShieldCheck } from 'lucide-react'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import { VoiceFirstEntry } from './voice-first-entry'
import { InstallApp } from '@/components/app/common/install-app'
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
        <div className="mx-auto max-w-3xl text-center text-sw-ink">
          <Sticker tone="lime">
            <ShieldCheck aria-hidden /> {t('pub.hero.badge')}
          </Sticker>
          <h2 className="mt-5 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest md:text-5xl">
            {t('pub.hero.title')}
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-sw-muted">
            {t('pub.hero.sub')}
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <ArrowButton href="/app/medicines">{t('pub.hero.search')}</ArrowButton>
            <ArrowButton href="/help" variant="outline">{t('pub.hero.how')}</ArrowButton>
          </div>
          <InstallApp />
        </div>
      )}
    </div>
  )
}
