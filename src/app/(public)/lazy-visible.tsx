'use client'

// Defer below-fold client islands (voice entry, install prompt,
// public directory) until they approach the viewport, so their JS
// and fetches stay off the LCP critical path on Slow 4G. A timed
// fallback mounts them anyway for no-scroll/IO-less environments;
// the placeholder reserves the same space to avoid layout shift.
import * as React from 'react'

export function LazyVisible({
  children,
  placeholder,
  rootMargin = '600px',
  fallbackMs = 2000,
}: {
  children: React.ReactNode
  placeholder: React.ReactNode
  rootMargin?: string
  /** Mount anyway after this long (no-scroll / IO-less safety). */
  fallbackMs?: number
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [visible, setVisible] = React.useState(false)
  React.useEffect(() => {
    if (visible) return
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible(true)
      },
      { rootMargin },
    )
    io.observe(el)
    const fallback = window.setTimeout(() => setVisible(true), fallbackMs)
    return () => {
      io.disconnect()
      window.clearTimeout(fallback)
    }
  }, [visible, rootMargin, fallbackMs])
  return <div ref={ref}>{visible ? children : placeholder}</div>
}
