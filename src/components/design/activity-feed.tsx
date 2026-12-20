// ActivityFeed — vertical feed of recent events (icon dot + title + time).
// Use for: dashboard "recent activity" / audit-style lists with real records.
// Not for: navigation rows (RichRow) or step progress (Timeline).

import * as React from "react"

import { cn } from "@/lib/utils"
import { EmptyArt } from "./empty-art"

const TONES = {
  forest: "bg-sw-forest text-sw-lime",
  ok: "bg-sw-mint text-sw-forest",
  warn: "bg-warning-bg text-warning",
  bad: "bg-danger-bg text-destructive",
  info: "bg-info-bg text-info",
  muted: "bg-muted text-muted-foreground",
} as const

export interface ActivityItem {
  icon?: React.ReactNode
  title: React.ReactNode
  sub?: React.ReactNode
  time?: React.ReactNode
  tone?: keyof typeof TONES
}

/**
 * Vertical activity timeline: icon dots on a hairline rail, title +
 * sub, time pinned to the end. Empty list renders EmptyArt when
 * `emptyTitle` is given (translated by the caller — no hardcoded
 * copy), otherwise renders nothing.
 */
export function ActivityFeed({
  items,
  emptyTitle,
  emptySub,
  className,
}: {
  items: ActivityItem[]
  emptyTitle?: React.ReactNode
  emptySub?: React.ReactNode
  className?: string
}) {
  if (items.length === 0) {
    if (!emptyTitle) return null
    return <EmptyArt kind="search" title={emptyTitle} sub={emptySub} className={className} />
  }

  return (
    <ol data-slot="activity-feed" className={cn("relative min-w-0", className)}>
      {items.map((item, i) => {
        const last = i === items.length - 1
        return (
          <li key={i} className="relative flex gap-3.5 pb-5 last:pb-0">
            {/* Rail: from this dot's centre down to the next. */}
            {!last ? (
              <span
                aria-hidden="true"
                className="absolute start-[19px] top-11 h-[calc(100%-2.25rem)] w-px bg-[linear-gradient(180deg,var(--sw-hairline),transparent)]"
              />
            ) : null}
            <span
              aria-hidden="true"
              className={cn(
                "relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full ring-4 ring-card [&>svg]:size-[18px]",
                TONES[item.tone ?? "forest"]
              )}
            >
              {item.icon ?? <span className="size-2 rounded-full bg-current" />}
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <p className="min-w-0 flex-1 text-base font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">
                  {item.title}
                </p>
                {item.time ? (
                  <span className="sw-tabular shrink-0 text-sm leading-snug text-muted-foreground">{item.time}</span>
                ) : null}
              </div>
              {item.sub ? (
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{item.sub}</p>
              ) : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
