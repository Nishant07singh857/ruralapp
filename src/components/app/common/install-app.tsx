'use client'
// PWA install prompt — app banana hai (papa): installable premium app,
// TWA/Play Store wrapper opens this same PWA. Hidden when already installed.
import * as React from 'react'
import { Download, X } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: string }>
}

export function InstallApp() {
  const t = useT()
  const [deferred, setDeferred] = React.useState<BeforeInstallPromptEvent | null>(null)
  const [dismissed, setDismissed] = React.useState(false)

  React.useEffect(() => {
    // Ek baar band = 30 din tak dobara nahi (har visit par wapas nahi).
    try {
      const until = Number(localStorage.getItem('swasth-install-dismissed-until') || 0)
      if (until > Date.now()) { setDismissed(true); return }
    } catch { /* storage nahi: state hi kaafi */ }
    if (window.matchMedia('(display-mode: standalone)').matches) return
    const handler = (e: Event) => { e.preventDefault(); setDeferred(e as BeforeInstallPromptEvent) }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  if (!deferred || dismissed) return null
  return (
    <div className="mx-auto mt-6 flex max-w-xl items-center gap-3 rounded-sheet bg-sw-mint p-4">
      <button
        type="button"
        className="pressable flex min-h-14 flex-1 items-center justify-center gap-2 rounded-full bg-sw-forest text-lg font-semibold text-white"
        onClick={async () => {
          await deferred.prompt()
          const c = await deferred.userChoice
          setDeferred(null)
          if (c.outcome !== 'accepted') {
            try { localStorage.setItem('swasth-install-dismissed-until', String(Date.now() + 30 * 86_400_000)) } catch { /* ignore */ }
            setDismissed(true)
          }
        }}
      >
        <Download className="h-6 w-6" aria-hidden /> {t('app.install')}
      </button>
      <button type="button" aria-label={t('pubv2.dismiss')} onClick={() => {
          try { localStorage.setItem('swasth-install-dismissed-until', String(Date.now() + 30 * 86_400_000)) } catch { /* ignore */ }
          setDismissed(true)
        }} className="pressable flex min-h-12 min-w-12 items-center justify-center rounded-full border border-sw-hairline bg-white/70 text-sw-forest">
        <X className="mx-auto h-5 w-5" aria-hidden />
      </button>
    </div>
  )
}
