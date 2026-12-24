'use client'

// Sonner Toaster, mounted at idle: toasts only fire on user
// interaction, so the sonner chunk does not belong in first-load JS
// or on the LCP critical path (Lighthouse). toast() calls import
// from 'sonner' directly and queue until the Toaster mounts; the
// first pointer/key interaction also mounts it immediately.
import * as React from 'react'
import dynamic from 'next/dynamic'

const Toaster = dynamic(() => import('sonner').then((m) => m.Toaster), { ssr: false })

export function ToasterLazy() {
  const [ready, setReady] = React.useState(false)
  React.useEffect(() => {
    const mount = () => setReady(true)
    const idle =
      typeof window.requestIdleCallback === 'function'
        ? window.requestIdleCallback(mount, { timeout: 4000 })
        : window.setTimeout(mount, 2500)
    window.addEventListener('pointerdown', mount, { once: true })
    window.addEventListener('keydown', mount, { once: true })
    return () => {
      if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle as number)
      window.clearTimeout(idle as number)
      window.removeEventListener('pointerdown', mount)
      window.removeEventListener('keydown', mount)
    }
  }, [])
  if (!ready) return null
  return (
    <Toaster
      richColors
      position="bottom-center"
      offset={{ bottom: 'calc(var(--sw-bottom-nav-h, 5.5rem) + 1rem)' }}
      mobileOffset={{ bottom: 'calc(var(--sw-bottom-nav-h, 5.5rem) + 1rem + env(safe-area-inset-bottom))', left: '1rem', right: '1rem' }}
    />
  )
}
