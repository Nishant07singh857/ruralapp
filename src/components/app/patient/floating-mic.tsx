'use client'

// Floating mic on patient screens (zero-learning: help is always one tap
// away, bottom-right, above the mobile nav). Hidden on home (giant hero
// mic lives there) and on the voice screen itself.

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Mic } from 'lucide-react'
import { VOICE_AUTOSTART_KEY } from './voice-hero'

export function FloatingVoiceMic() {
  const t = useT()
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  if (view === 'home' || view === 'voice-order') return null
  return (
    <button
      type="button"
      aria-label={t('voice.hero.button')}
      onClick={() => {
        try { sessionStorage.setItem(VOICE_AUTOSTART_KEY, '1') } catch { /* ignore */ }
        setView('voice-order')
      }}
      className="fixed bottom-24 right-4 z-40 flex h-16 w-16 items-center justify-center rounded-full border-2 border-primary bg-primary text-primary-foreground shadow-xl transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring md:bottom-6"
    >
      <Mic className="h-8 w-8" aria-hidden />
    </button>
  )
}
