'use client'
// Shared listing shell (fix round 5): the lazy placeholder and the
// directory's own loading state render THIS exact shell — heading,
// note, search box, skeleton rows, open-app row — so a listing is
// one matched skeleton stage, not placeholder → different skeleton
// → content. The placeholder's search is disabled; everything else
// is pixel-identical, so mounting the real directory shifts nothing.
import * as React from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'

export function DirectorySkeletonRows({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="mt-6 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card">
      {/* Visible loading label, not skeleton bars alone (re-audit 5:
          honest "loading" state while the listing settles). */}
      <p aria-hidden className="border-b border-sw-hairline px-5 py-3 text-sm font-bold text-sw-muted sm:px-6">{label}</p>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden className={`px-5 py-4 sm:px-6 ${i > 0 ? 'border-t border-sw-hairline' : ''}`}>
          <div className="sw-skeleton h-5 w-2/5 max-w-full rounded-full" />
          <div className="sw-skeleton mt-2.5 h-4 w-3/5 max-w-full rounded-full" />
        </div>
      ))}
    </div>
  )
}

export function DirectoryShell({
  heading,
  note,
  search,
  children,
  ctaHref,
  ctaLabel,
  loginNote,
}: {
  heading: string
  note?: string
  /** Search box node: live input in the directory, disabled twin in
   *  the lazy placeholder. */
  search: React.ReactNode
  children: React.ReactNode
  ctaHref: string
  ctaLabel: string
  loginNote: string
}) {
  return (
    <div className="mt-14 sm:mt-20">
      <h2 className="text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-4xl">{heading}</h2>
      {note ? (
        <p className="mt-4 max-w-2xl rounded-card border border-sw-olive/30 bg-sw-mint/70 px-4 py-3 text-base leading-relaxed text-sw-forest dark:bg-white/5 dark:text-sw-cream">{note}</p>
      ) : null}
      {search}
      {children}
      <p className="mt-5 flex flex-wrap items-center gap-3 text-base text-sw-muted">
        <Link
          href={ctaHref}
          prefetch={false}
          className="pressable inline-flex min-h-12 items-center rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
        >
          {ctaLabel}
        </Link>
        <span>{loginNote}</span>
      </p>
    </div>
  )
}

/** Disabled twin of the directory search box for the placeholder. */
export function DirectorySearchShell({ placeholder }: { placeholder: string }) {
  return (
    <div aria-hidden className="mt-6 flex min-h-14 max-w-xl items-center gap-2 rounded-[0.75rem] border border-input bg-sw-card py-1 pe-1.5 ps-5">
      <Search className="h-5 w-5 shrink-0 text-sw-muted" />
      <span className="flex h-11 min-w-0 flex-1 items-center text-base text-sw-muted">{placeholder}</span>
    </div>
  )
}
