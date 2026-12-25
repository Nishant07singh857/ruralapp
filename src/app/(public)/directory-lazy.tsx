'use client'

// Public directory island, code-split + viewport-deferred: it sits
// below the hero, and its JS + API fetch competed with LCP on
// Slow 4G. Fix round 5: the placeholder is the SAME shell the
// directory renders while loading (directory-shell.tsx) — one
// matched skeleton stage instead of placeholder → skeleton →
// content, with zero layout shift when the island mounts.
import dynamic from 'next/dynamic'
import { LazyVisible } from './lazy-visible'
import { DirectorySearchShell, DirectoryShell, DirectorySkeletonRows } from './directory-shell'
import type { DirectoryKind } from './public-directory'

const PublicDirectory = dynamic(
  () => import('./public-directory').then((m) => m.PublicDirectory),
  { ssr: false },
)

const APP_HREF: Record<DirectoryKind, string> = {
  medicines: '/app/medicines',
  doctors: '/app/doctors',
  pharmacies: '/app/pharmacies',
  labs: '/app/labs',
}

export function PublicDirectoryLazy({
  kind,
  heading,
  note,
  searchLabel,
  loadingLabel,
  ctaLabel,
  loginNote,
}: {
  kind: DirectoryKind
  heading: string
  note?: string
  searchLabel: string
  loadingLabel: string
  ctaLabel: string
  loginNote: string
}) {
  return (
    <LazyVisible
      // Mount (and start the fetch) well before the listing scrolls
      // into view so it is settled by the time it is read; the
      // placeholder shell is identical, so this shifts nothing.
      rootMargin="1200px"
      fallbackMs={300}
      placeholder={
        <DirectoryShell
          heading={heading}
          note={note}
          search={<DirectorySearchShell placeholder={searchLabel} />}
          ctaHref={APP_HREF[kind]}
          ctaLabel={ctaLabel}
          loginNote={loginNote}
        >
          <DirectorySkeletonRows label={loadingLabel} />
        </DirectoryShell>
      }
    >
      <PublicDirectory kind={kind} heading={heading} />
    </LazyVisible>
  )
}
