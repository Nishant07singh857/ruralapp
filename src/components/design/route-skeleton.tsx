import { Skeleton } from "@/components/ui/skeleton"

/**
 * Route-level loading skeletons (loading.tsx fallbacks). Server-safe,
 * zero JS: the idle frame is shaped like the screen it precedes, fills
 * the full viewport (100dvh, safe-area aware, cream full-bleed) so a
 * slow chunk/network never shows a white letterbox or a lone spinner.
 * Skeleton pulse already respects prefers-reduced-motion.
 */

function CardRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-4 rounded-[1.75rem] border border-sw-hairline bg-sw-card p-5"
        >
          <Skeleton className="size-14 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-5 w-2/3 rounded-full" />
            <Skeleton className="h-4 w-1/3 rounded-full" />
          </div>
          <Skeleton className="h-10 w-20 shrink-0 rounded-full" />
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
      className="flex h-dvh overflow-hidden bg-sw-cream text-sw-ink"
    >
      <div
        aria-hidden
        className="hidden w-24 shrink-0 flex-col gap-3 bg-sw-forest px-3 py-5 min-[600px]:flex min-[840px]:w-56 min-[1200px]:w-64"
      >
        <Skeleton className="h-8 w-3/4 rounded-full bg-sw-cream/20" />
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-full bg-sw-cream/15" />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div
          aria-hidden
          className="flex min-h-14 shrink-0 items-center gap-3 border-b border-sw-hairline px-4 pt-[env(safe-area-inset-top)]"
        >
          <Skeleton className="size-10 rounded-full" />
          <Skeleton className="h-5 w-32 rounded-full" />
          <Skeleton className="ms-auto size-10 rounded-full" />
        </div>
        <div className="mx-auto w-full max-w-6xl flex-1 overflow-hidden px-4 py-6 min-[1200px]:max-w-7xl">
          <Skeleton className="mb-5 h-9 w-56 max-w-full rounded-full" aria-hidden />
          <CardRows rows={4} />
        </div>
        {/* Bottom-nav placeholder keeps the mobile frame stable. */}
        <div
          aria-hidden
          className="mx-3 mb-[calc(0.75rem+env(safe-area-inset-bottom))] h-16 shrink-0 rounded-full border border-sw-hairline bg-sw-card min-[600px]:hidden"
        />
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
      className="flex min-h-dvh flex-col bg-sw-cream text-sw-ink"
    >
      <div
        aria-hidden
        className="flex min-h-14 shrink-0 items-center gap-3 border-b border-sw-hairline px-4 pt-[env(safe-area-inset-top)] sm:px-6"
      >
        <Skeleton className="size-10 rounded-full" />
        <Skeleton className="h-5 w-28 rounded-full" />
        <Skeleton className="ms-auto h-11 w-28 rounded-full" />
      </div>
      <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <Skeleton className="h-12 w-3/4 max-w-xl rounded-[1.25rem]" aria-hidden />
        <Skeleton className="mt-4 h-6 w-1/2 max-w-md rounded-full" aria-hidden />
        <div className="mt-8">
          <CardRows rows={3} />
        </div>
      </div>
      <div
        aria-hidden
        className="h-24 shrink-0 rounded-t-[2.25rem] bg-sw-forest-deep pb-[env(safe-area-inset-bottom)]"
      />
    </div>
  )
}
