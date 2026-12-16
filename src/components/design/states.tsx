import * as React from "react"
import { Inbox, TriangleAlert } from "lucide-react"

import { cn } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * Premium empty / error / loading states. Every string arrives via
 * props — callers resolve i18n keys, so these work in all languages
 * with zero hardcoded copy. One primary action per state (`action`).
 */

function StateShell({
  icon,
  title,
  description,
  action,
  className,
  role,
}: {
  icon: React.ReactNode
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
  role?: "alert" | "status"
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex flex-col items-center gap-3 rounded-[1.75rem] border border-sw-hairline bg-sw-card px-6 py-10 text-center",
        className
      )}
    >
      <span
        aria-hidden="true"
        className="flex size-16 items-center justify-center rounded-full bg-sw-sage text-sw-forest [&>svg]:size-8"
      >
        {icon}
      </span>
      <p className="text-xl font-medium tracking-tight text-sw-ink">{title}</p>
      {description ? (
        <p className="max-w-prose text-base leading-relaxed text-sw-muted">
          {description}
        </p>
      ) : null}
      {action ? <div className="pt-2">{action}</div> : null}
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
      icon={icon ?? <TriangleAlert />}
      title={title}
      description={description}
      action={action}
      className={className}
    />
  )
}

/**
 * Loading state shaped like real content (card rows), announced via
 * role="status". `label` is the translated loading text (visually
 * hidden unless `showLabel`).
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
      className={cn("flex flex-col gap-3", className)}
    >
      {showLabel ? (
        <p className="text-base text-sw-muted">{label}</p>
      ) : (
        <span className="sr-only">{label}</span>
      )}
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
