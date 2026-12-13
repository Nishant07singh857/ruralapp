'use client'
// Papa final: bas ek option upar — Voice Operation toggle.
// ON = voice-first giant mic (phone chalana na aane walon ke liye).
// OFF = normal premium site/app navigation. Simple, one toggle only.
import * as React from 'react'
import Link from 'next/link'
import { Mic, ShieldCheck } from 'lucide-react'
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
        <div className="mx-auto max-w-3xl text-center">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> {t('pub.hero.badge')}
          </p>
          <h2 className="mt-5 text-3xl font-bold leading-tight tracking-tight md:text-5xl">
            {t('pub.hero.title')}
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground md:text-lg">
            {t('pub.hero.sub')}
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href="/app/medicines" className="min-h-14 rounded-xl bg-primary px-8 py-4 text-lg font-semibold text-primary-foreground shadow-sm hover:bg-primary/90">
              {t('pub.hero.search')}
            </Link>
            <Link href="/help" className="min-h-14 rounded-xl border border-border bg-background px-8 py-4 text-lg font-semibold hover:bg-accent">
              {t('pub.hero.how')}
            </Link>
          </div>
          <InstallApp />
        </div>
      )}
    </div>
  )
}
