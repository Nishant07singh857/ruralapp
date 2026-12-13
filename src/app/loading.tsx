export default function Loading() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6" role="status" aria-label="Loading">
      <div className="h-12 w-12 animate-spin rounded-full border-4 border-emerald-900/15 border-t-emerald-800" />
      <p className="text-sm text-muted-foreground">Loading…</p>
    </div>
  )
}
