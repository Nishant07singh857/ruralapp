// Public route loading: header/footer are already mounted by
// (public)/layout.tsx, so this skeleton only fills <main> and is
// shaped like the page hero it precedes (badge, title, sub, CTAs,
// forest panel) — no fake chrome, no layout shift on arrival.
export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="mx-auto w-full max-w-7xl px-5 py-10 sm:px-6 sm:py-16 lg:px-8"
    >
      <div aria-hidden className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="min-w-0 lg:col-span-7">
          <div className="sw-skeleton h-9 w-40 rounded-full" />
          <div className="sw-skeleton mt-5 h-12 w-4/5 max-w-xl rounded-card" />
          <div className="sw-skeleton mt-3 h-12 w-3/5 max-w-md rounded-card" />
          <div className="sw-skeleton mt-5 h-5 w-2/3 max-w-lg rounded-full" />
          <div className="sw-skeleton mt-2.5 h-5 w-1/2 max-w-md rounded-full" />
          <div className="mt-7 flex flex-wrap gap-3">
            <div className="h-14 w-48 rounded-full bg-sw-forest/85" />
            <div className="sw-skeleton h-14 w-40 rounded-full" />
          </div>
        </div>
        <div className="rounded-sheet bg-[linear-gradient(160deg,#0d443c,var(--sw-forest)_55%,var(--sw-forest-deep))] p-6 max-lg:hidden lg:col-span-5">
          <div className="sw-skeleton-dark mt-10 h-14 w-14 rounded-full" />
          <div className="sw-skeleton-dark mt-5 h-5 w-3/4 rounded-full" />
          <div className="sw-skeleton-dark mt-3 h-5 w-2/3 rounded-full" />
          <div className="sw-skeleton-dark mt-3 h-5 w-1/2 rounded-full" />
        </div>
      </div>
      <div aria-hidden className="mt-14 space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-sheet border border-sw-hairline bg-sw-card px-5 py-4 sm:px-6">
            <div className="sw-skeleton h-5 w-2/5 max-w-full rounded-full" />
            <div className="sw-skeleton mt-2.5 h-4 w-3/5 max-w-full rounded-full" />
          </div>
        ))}
      </div>
    </div>
  )
}
