'use client'

// Zero-learning primitives (papa's core principle: "jo insan ko app nahi
// chalne aata hai unke liye hai"). Every patient-facing flow we touch uses:
//   * Back + Home ALWAYS visible, big, icon + word (never icon-only mystery)
//   * One primary action per screen, huge touch target, icon first
//   * Errors in simple spoken words (Hindi first) AND read aloud on tap of
//     the speaker button; never raw codes/stack text
// Checklist: docs/QA_ZERO_LEARNING.md

import * as React from 'react'
import { ArrowLeft, Home, Volume2, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAppStore, type ViewKey } from '@/store/app-store'
import { speak } from '@/lib/voice/speech'

export function BackHomeBar({ backView, homeView = 'home' as ViewKey, title }: {
  backView: ViewKey
  homeView?: ViewKey
  title?: string
}) {
  const setView = useAppStore((s) => s.setView)
  const lang = useAppStore((s) => s.lang)
  const hi = lang === 'hi'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" className="min-h-12 shrink-0 px-4 text-base" onClick={() => setView(backView)} aria-label={hi ? 'पीछे जाएँ' : 'Back'}>
        <ArrowLeft className="h-6 w-6 rtl:-scale-x-100" aria-hidden /> {hi ? 'पीछे' : 'Back'}
      </Button>
      <Button variant="outline" className="min-h-12 shrink-0 px-4 text-base" onClick={() => setView(homeView)} aria-label={hi ? 'घर' : 'Home'}>
        <Home className="h-6 w-6" aria-hidden /> {hi ? 'घर' : 'Home'}
      </Button>
      {title ? <h1 className="ms-1 min-w-0 flex-1 break-words text-xl font-semibold leading-tight">{title}</h1> : null}
    </div>
  )
}

/** Simple-words error, spoken on demand. `message` must be plain Hindi-first. */
export function SpokenError({ message }: { message: string }) {
  const lang = useAppStore((s) => s.lang)
  if (!message) return null
  return (
    <div role="alert" className="flex items-start gap-3 rounded-sheet border border-destructive/40 bg-destructive/10 p-4">
      <AlertTriangle className="mt-1 h-7 w-7 shrink-0 text-destructive" />
      <p className="flex-1 text-lg leading-snug">{message}</p>
      <Button variant="outline" className="min-h-12 shrink-0 px-3" onClick={() => speak(message, lang)} aria-label="Suniye / Listen">
        <Volume2 className="h-6 w-6" /> Suniye
      </Button>
    </div>
  )
}
