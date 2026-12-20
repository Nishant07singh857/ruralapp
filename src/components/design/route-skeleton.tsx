import { Skeleton } from "@/components/ui/skeleton"

/**
 * Route-level loading skeletons (loading.tsx fallbacks). Server-safe,
 * zero JS: the idle frame is shaped like the screen it precedes —
 * forest rail, frosted topbar, stat hero, segmented pill, rich rows —
 * fills the full viewport (100dvh, safe-area aware, cream full-bleed)
 * and shimmers instead of pulsing grey. Reduced-motion stills it.
 */

function CardRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-4 rounded-sheet border border-border bg-card p-5"
        >
          <Skeleton className="sw-skeleton size-12 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="sw-skeleton h-5 rounded-full" style={{ width: `${64 - i * 10}%` }} />
            <Skeleton className="sw-skeleton h-4 rounded-full" style={{ width: `${40 - i * 6}%` }} />
          </div>
          <Skeleton className="sw-skeleton h-8 w-20 shrink-0 rounded-full max-[380px]:hidden" />
        </div>
      ))}
    </div>
  )
}

/** Signed-in panel frame: forest rail (tablet+) + topbar + editorial column. */
export function PanelRouteSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="sw-shell-bg flex h-dvh overflow-hidden text-foreground"
    >
      <div
        aria-hidden
        className="sw-rail hidden w-24 shrink-0 flex-col gap-2.5 px-3 py-5 min-[600px]:flex min-[840px]:w-56 min-[1200px]:w-64"
      >
        <Skeleton className="sw-skeleton-dark mb-3 h-8 w-3/4 rounded-full" />
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton
            key={i}
            className={
              i === 0
                ? "h-12 w-full rounded-full bg-sw-lime/70"
                : "sw-skeleton-dark h-12 w-full rounded-full"
            }
          />
        ))}
        <Skeleton className="sw-skeleton-dark mt-auto h-10 w-full rounded-full" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div
          aria-hidden
          className="sw-topbar flex min-h-16 shrink-0 items-center gap-3 px-4 pt-[env(safe-area-inset-top)]"
        >
          <Skeleton className="sw-skeleton size-12 rounded-full" />
          <Skeleton className="sw-skeleton h-5 w-32 rounded-full" />
          <Skeleton className="sw-skeleton ms-auto size-12 rounded-full" />
          <Skeleton className="sw-skeleton size-12 rounded-full" />
        </div>
        <div className="sw-stagger mx-auto w-full max-w-6xl flex-1 overflow-hidden px-4 py-6 min-[1200px]:max-w-7xl">
          <Skeleton className="sw-skeleton mb-2 h-4 w-28 rounded-full" aria-hidden />
          <Skeleton className="sw-skeleton mb-6 h-10 w-72 max-w-full rounded-sheet" aria-hidden />
          {/* Stat-hero pair, then the segmented pill, then rich rows. */}
          <div aria-hidden className="mb-4 grid gap-4 min-[700px]:grid-cols-2">
            <div className="rounded-sheet bg-[linear-gradient(150deg,var(--sw-forest),var(--sw-forest-deep))] p-5">
              <Skeleton className="sw-skeleton-dark h-4 w-28 rounded-full" />
              <Skeleton className="sw-skeleton-dark mt-3 h-10 w-40 max-w-full rounded-sheet" />
              <Skeleton className="sw-skeleton-dark mt-4 h-12 w-full rounded-sheet" />
            </div>
            <div className="rounded-sheet border border-border bg-card p-5 max-[699px]:hidden">
              <Skeleton className="sw-skeleton h-4 w-28 rounded-full" />
              <Skeleton className="sw-skeleton mt-3 h-10 w-32 rounded-sheet" />
              <Skeleton className="sw-skeleton mt-4 h-12 w-full rounded-sheet" />
            </div>
          </div>
          <Skeleton className="sw-skeleton mb-4 h-12 w-full max-w-md rounded-full" aria-hidden />
          <CardRows rows={3} />
        </div>
        {/* Bottom-nav placeholder keeps the mobile frame stable. */}
        <div
          aria-hidden
          className="mx-3 mb-[calc(0.75rem+env(safe-area-inset-bottom))] flex h-16 shrink-0 items-center justify-around rounded-full border border-border bg-card px-4 min-[600px]:hidden"
        >
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton
              key={i}
              className={i === 0 ? "h-10 w-14 rounded-full bg-sw-lime/70" : "sw-skeleton size-10 rounded-full"}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

/** Public / auth frame: header bar + hero + cards on cream. */
export function PublicRouteSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="sw-shell-bg flex min-h-dvh flex-col text-foreground"
    >
      <div
        aria-hidden
        className="sw-topbar flex min-h-14 shrink-0 items-center gap-3 px-4 pt-[env(safe-area-inset-top)] sm:px-6"
      >
        <Skeleton className="sw-skeleton size-10 rounded-full" />
        <Skeleton className="sw-skeleton h-5 w-28 rounded-full" />
        <Skeleton className="sw-skeleton ms-auto h-11 w-28 rounded-full" />
      </div>
      <div className="sw-stagger mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <Skeleton className="sw-skeleton h-4 w-32 rounded-full" aria-hidden />
        <Skeleton className="sw-skeleton mt-4 h-14 w-3/4 max-w-xl rounded-card" aria-hidden />
        <Skeleton className="sw-skeleton mt-3 h-14 w-1/2 max-w-md rounded-card" aria-hidden />
        <Skeleton className="sw-skeleton mt-5 h-6 w-2/3 max-w-lg rounded-full" aria-hidden />
        <div aria-hidden className="mt-7 flex flex-wrap gap-3">
          <Skeleton className="h-14 w-44 rounded-full bg-sw-forest/85" />
          <Skeleton className="sw-skeleton h-14 w-36 rounded-full" />
        </div>
        <div className="mt-10">
          <CardRows rows={3} />
        </div>
      </div>
      <div
        aria-hidden
        className="sw-rail h-24 shrink-0 rounded-t-sheet pb-[env(safe-area-inset-bottom)]"
      />
    </div>
  )
}
