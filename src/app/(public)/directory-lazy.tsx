'use client'

// Public directory island, code-split + viewport-deferred: it sits
// below the hero, and its JS + API fetch competed with LCP on
// Slow 4G. The placeholder mirrors the directory's heading/search
// shell so there is no layout shift when it mounts.
import dynamic from 'next/dynamic'
import { LazyVisible } from './lazy-visible'
import type { DirectoryKind } from './public-directory'

const PublicDirectory = dynamic(
  () => import('./public-directory').then((m) => m.PublicDirectory),
  { ssr: false },
)

export function PublicDirectoryLazy({ kind, heading }: { kind: DirectoryKind; heading: string }) {
  return (
    <LazyVisible
      placeholder={
        <div className="mt-14 sm:mt-20" aria-hidden>
          <h2 className="text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-4xl">{heading}</h2>
          <div className="mt-6 min-h-14 max-w-xl rounded-full border border-sw-hairline bg-sw-card" />
          <p className="mt-6 text-base text-sw-muted">…</p>
        </div>
      }
    >
      <PublicDirectory kind={kind} heading={heading} />
    </LazyVisible>
  )
}
