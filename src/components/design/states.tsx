import * as React from "react"
import { Inbox, TriangleAlert } from "lucide-react"

import { cn } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * Premium empty / error / loading states. Every string arrives via
 * props — callers resolve i18n keys, so these work in all languages
 * with zero hardcoded copy. One primary action per state (`action`).
 * For list empties prefer EmptyArt (illustrated); these stay for
 * compact/inline contexts.
 */

function StateShell({
  icon,
  title,
  description,
  action,
  className,
  role,
  tone = "empty",
}: {
  icon: React.ReactNode
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
  role?: "alert" | "status"
  tone?: "empty" | "error"
}) {
  return (
    <div
      role={role}
      className={cn(
        "sw-fade-up relative flex flex-col items-center gap-3 overflow-hidden rounded-sheet border px-6 py-10 text-center",
        tone === "error"
          ? "border-destructive/30 bg-[linear-gradient(165deg,var(--card),var(--danger-bg)))]"
          : "border-border bg-[linear-gradient(165deg,var(--card),var(--muted))]",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -top-14 start-1/2 size-44 -translate-x-1/2 rounded-full rtl:translate-x-1/2",
          tone === "error" ? "bg-[var(--danger-bg)]" : "bg-sw-mint/80"
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          "sw-float relative flex size-16 items-center justify-center rounded-full ring-4 [&>svg]:size-8",
          tone === "error"
            ? "bg-white text-destructive ring-danger-bg"
            : "bg-white text-sw-forest ring-sw-mint"
        )}
      >
        {icon}
      </span>
      <p className="relative max-w-md text-xl font-semibold leading-snug tracking-[-0.01em] text-card-foreground [overflow-wrap:anywhere]">
        {title}
      </p>
      {description ? (
        <p className="relative max-w-prose text-base leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
          {description}
        </p>
      ) : null}
      {action ? <div className="relative pt-2">{action}</div> : null}
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  icon?: React.ReactNode
  className?: string
}) {
  return (
    <StateShell
      icon={icon ?? <Inbox />}
      title={title}
      description={description}
      action={action}
      className={className}
    />
  )
}

export function ErrorState({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  /** Typically a retry ArrowButton/Button with a translated label. */
  action?: React.ReactNode
  icon?: React.ReactNode
  className?: string
}) {
  return (
    <StateShell
      role="alert"
      tone="error"
      icon={icon ?? <TriangleAlert />}
      title={title}
      description={description}
      action={action}
      className={className}
    />
  )
}

/**
 * Loading state shaped like real content: a stat-hero block, then
 * rich rows — shimmering (premium sweep, not a grey pulse),
 * staggered in, announced via role="status". `label` is the
 * translated loading text (visually hidden unless `showLabel`).
 */
export function LoadingState({
  label,
  rows = 3,
  showLabel = false,
  className,
}: {
  label: string
  rows?: number
  showLabel?: boolean
  className?: string
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={showLabel ? undefined : label}
      className={cn("sw-fade-up sw-stagger flex flex-col gap-3 [animation-delay:150ms]", className)}
    >
      {showLabel ? (
        <p className="text-base text-sw-muted">{label}</p>
      ) : (
        <span className="sr-only">{label}</span>
      )}
      <div aria-hidden className="rounded-sheet border border-border bg-card p-5">
        <Skeleton className="sw-skeleton h-4 w-32 rounded-full" />
        <Skeleton className="sw-skeleton mt-3 h-10 w-44 max-w-full rounded-sheet" />
        <Skeleton className="sw-skeleton mt-4 h-12 w-full rounded-sheet" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          aria-hidden
          className="flex items-center gap-4 rounded-sheet border border-border bg-card p-5"
        >
          <Skeleton className="sw-skeleton size-12 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="sw-skeleton h-5 rounded-full" style={{ width: `${62 - i * 9}%` }} />
            <Skeleton className="sw-skeleton h-4 rounded-full" style={{ width: `${38 - i * 5}%` }} />
          </div>
          <Skeleton className="sw-skeleton h-8 w-20 shrink-0 rounded-full max-[380px]:hidden" />
        </div>
      ))}
    </div>
  )
}
