"use client"

// RichRow — tappable list row: avatar/icon, title, subtitle, value, chevron.
// Use for: entity lists that navigate (orders, patients, medicines).
// Not for: static info rows or form fields; whole row is the tap target.
import * as React from "react"
import { ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"

const AVATAR_TONES = {
  forest: "bg-sw-forest text-sw-lime",
  mint: "bg-sw-mint text-sw-forest",
  lime: "bg-sw-lime text-sw-forest",
  olive: "bg-sw-olive text-white",
  sage: "bg-sw-sage text-sw-forest",
} as const

const STATUS_TONES = {
  ok: { backgroundColor: "var(--success-bg)", color: "var(--success)" },
  warn: { backgroundColor: "var(--warning-bg)", color: "var(--warning)" },
  bad: { backgroundColor: "var(--danger-bg)", color: "var(--destructive)" },
  info: { backgroundColor: "var(--info-bg)", color: "var(--info)" },
  muted: { backgroundColor: "var(--muted)", color: "var(--muted-foreground)" },
} as const

/** Initials from a name: first grapheme of up to two words (Indic-safe). */
function initialsOf(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return "?"
  if (words.length === 1 && [...words[0]].length <= 2) return words[0].toUpperCase()
  return words
    .slice(0, 2)
    .map((w) => [...w][0] ?? "")
    .join("")
    .toUpperCase()
}

/**
 * Rich list row: avatar/initials or icon chip, title + sub, status
 * pill + meta on the end, optional chevron. Renders a real <button>
 * when `onClick` is set (press motion, focus ring, 64px+ target),
 * otherwise a plain row. Title/sub wrap — never clipped at 320px,
 * matras keep their headroom via relaxed leading.
 */
export function RichRow({
  avatarText,
  avatarTone = "mint",
  icon,
  title,
  sub,
  meta,
  status,
  statusTone = "muted",
  onClick,
  chevron,
  right,
  className,
  metaClassName,
}: {
  avatarText?: string
  avatarTone?: keyof typeof AVATAR_TONES
  icon?: React.ReactNode
  title: React.ReactNode
  sub?: React.ReactNode
  meta?: React.ReactNode
  status?: React.ReactNode
  statusTone?: keyof typeof STATUS_TONES
  onClick?: () => void
  chevron?: boolean
  right?: React.ReactNode
  className?: string
  /** Extra classes for the meta text (e.g. hide long CTA meta on phones
   *  so title/sub never squeeze into mid-word breaks). */
  metaClassName?: string
}) {
  const showChevron = chevron ?? Boolean(onClick)

  const inner = (
    <>
      {avatarText ? (
        <span
          aria-hidden="true"
          className={cn(
            "flex size-12 shrink-0 items-center justify-center rounded-full text-base font-bold leading-none ring-2 ring-white/60",
            AVATAR_TONES[avatarTone]
          )}
        >
          {initialsOf(avatarText)}
        </span>
      ) : icon ? (
        <span
          aria-hidden="true"
          className="flex size-12 shrink-0 items-center justify-center rounded-sheet bg-sw-mint text-sw-forest [&>svg]:size-5"
        >
          {icon}
        </span>
      ) : null}

      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold leading-snug text-card-foreground [overflow-wrap:anywhere]">
          {title}
        </span>
        {sub ? (
          <span className="mt-0.5 block text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{sub}</span>
        ) : null}
      </span>

      {right ?? (
        <span className="flex max-w-[42%] shrink-0 flex-col items-end gap-1 text-end">
          {status ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-bold leading-tight"
              style={STATUS_TONES[statusTone]}
            >
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
              <span className="[overflow-wrap:anywhere]">{status}</span>
            </span>
          ) : null}
          {meta ? (
            <span className={cn("sw-tabular text-sm leading-snug text-muted-foreground [overflow-wrap:anywhere]", metaClassName)}>{meta}</span>
          ) : null}
        </span>
      )}

      {showChevron ? (
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground rtl:rotate-180" />
      ) : null}
    </>
  )

  const classes = cn(
    "flex w-full min-w-0 items-center gap-3.5 rounded-card border border-border bg-card px-4 py-3.5 text-start text-card-foreground",
    onClick && "sw-press sw-focusable cursor-pointer hover:bg-muted/70",
    className
  )

  if (onClick) {
    return (
      <button type="button" onClick={onClick} data-slot="rich-row" className={classes}>
        {inner}
      </button>
    )
  }
  return (
    <div data-slot="rich-row" className={classes}>
      {inner}
    </div>
  )
}
