'use client'
// Papa final: bas ek option upar — Voice Operation toggle.
// ON = voice-first giant mic (phone chalana na aane walon ke liye).
// OFF = normal premium site/app navigation. Simple, one toggle only.
import * as React from 'react'
import Link from 'next/link'
import { Mic, ShieldCheck } from 'lucide-react'
import { VoiceFirstEntry } from './voice-first-entry'
import { InstallApp } from '@/components/app/common/install-app'

const KEY = 'swasth-voice-operation'

export function VoiceToggleHome() {
  const [voiceOn, setVoiceOn] = React.useState(true)
  React.useEffect(() => {
    try { setVoiceOn(localStorage.getItem(KEY) !== 'off') } catch { /* default ON */ }
  }, [])
  const toggle = (on: boolean) => {
    setVoiceOn(on)
    try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* ignore */ }
  }

  return (
    <div>
      {/* Top toggle — one option only */}
      <div className="mb-8 flex items-center justify-center gap-3">
        <span className="flex items-center gap-2 text-lg font-semibold">
          <Mic className="h-6 w-6 text-primary" aria-hidden /> Voice Operation
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={voiceOn}
          aria-label="Voice Operation"
          onClick={() => toggle(!voiceOn)}
          className={`relative h-12 w-24 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring ${voiceOn ? 'bg-primary' : 'bg-muted-foreground/40'}`}
        >
          <span className={`absolute top-1 h-10 w-10 rounded-full bg-white shadow transition-all ${voiceOn ? 'left-[52px]' : 'left-1'}`} />
          <span className={`absolute inset-y-0 flex items-center text-sm font-bold ${voiceOn ? 'left-3 text-primary-foreground' : 'right-3 text-white'}`}>
            {voiceOn ? 'ON' : 'OFF'}
          </span>
        </button>
      </div>

      {voiceOn ? (
        <>
          <VoiceFirstEntry />
          <InstallApp />
        </>
      ) : (
        <div className="mx-auto max-w-3xl text-center">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> सिर्फ़ verified pharmacies
          </p>
          <h2 className="mt-5 text-3xl font-bold leading-tight tracking-tight md:text-5xl">
            दवा नहीं मिल रही? आस-पास की verified pharmacy से खोजिए।
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground md:text-lg">
            गाँव में अक्सर ज़रूरी दवा एक दुकान पर नहीं मिलती। Swasth पर दवा खोजिए — stock न हो तो request
            भेजिए, नेटवर्क की pharmacies उपलब्धता और कीमत के साथ जवाब देंगी। साथ में doctor appointment और lab test भी।
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href="/app/medicines" className="min-h-14 rounded-xl bg-primary px-8 py-4 text-lg font-semibold text-primary-foreground shadow-sm hover:bg-primary/90">
              दवा खोजें
            </Link>
            <Link href="/help" className="min-h-14 rounded-xl border border-border bg-background px-8 py-4 text-lg font-semibold hover:bg-accent">
              कैसे काम करता है?
            </Link>
          </div>
          <InstallApp />
        </div>
      )}
    </div>
  )
}
