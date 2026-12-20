// SectionCard — standard content section: eyebrow + title + body on a card.
// Use for: grouping one topic per card in panels; tone sets the field colour.
// Not for: hero metrics (StatHero) or photo overlays (FrostedCard).

import * as React from "react"

import { cn } from "@/lib/utils"
import { Eyebrow } from "./eyebrow"

const TONES = {
  white: {
    card: "border-border bg-card text-card-foreground",
    title: "text-card-foreground",
    divider: "border-border",
    eyebrow: "olive" as const,
    glow: "bg-sw-mint/70",
  },
  cream: {
    card: "border-sw-hairline bg-sw-cream text-sw-ink",
    title: "text-sw-ink",
    divider: "border-sw-hairline",
    eyebrow: "olive" as const,
    glow: "bg-sw-lime/30",
  },
  mint: {
    card: "border-transparent bg-sw-mint text-sw-ink",
    title: "text-sw-ink",
    divider: "border-sw-forest/10",
    eyebrow: "forest" as const,
    glow: "bg-white/50",
  },
  forest: {
    card: "border-transparent bg-[linear-gradient(155deg,var(--sw-forest)_0%,var(--sw-forest-deep)_80%)] text-sw-cream",
    title: "text-sw-cream",
    divider: "border-white/15",
    eyebrow: "lime" as const,
    glow: "bg-sw-lime/20",
  },
} as const

/**
 * Editorial section card: ✦ eyebrow + title + action slot over a
 * hairline, then free content. The workhorse container for panel
 * sections — replaces flat bordered boxes with a corner glow, big
 * radius and real header hierarchy. Strings arrive translated.
 */
export function SectionCard({
  title,
  eyebrow,
  action,
  children,
  className,
  tone = "white",
}: {
  title?: React.ReactNode
  eyebrow?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
  tone?: keyof typeof TONES
}) {
  const t = TONES[tone]
  const hasHeader = Boolean(title || eyebrow || action)

  return (
    <section
      data-slot="section-card"
      className={cn(
        "relative min-w-0 overflow-hidden rounded-sheet border p-5 shadow-parcha sm:p-6",
        t.card,
        className
      )}
    >
      <span aria-hidden="true" className={cn("pointer-events-none absolute -end-12 -top-16 size-44 rounded-full", t.glow)} />
      <div className="relative min-w-0">
        {hasHeader ? (
          <header className={cn("mb-4 flex flex-wrap items-start gap-x-3 gap-y-2 border-b pb-4", t.divider)}>
            <div className="min-w-0 flex-1">
              {eyebrow ? (
                <Eyebrow tone={t.eyebrow} className={tone === "white" ? "dark:text-sw-lime" : undefined}>
                  {eyebrow}
                </Eyebrow>
              ) : null}
              {title ? (
                <h2
                  className={cn(
                    "text-xl font-semibold leading-snug tracking-[-0.01em] [overflow-wrap:anywhere] sm:text-2xl",
                    eyebrow && "mt-1.5",
                    t.title
                  )}
                >
                  {title}
                </h2>
              ) : null}
            </div>
            {action ? <div className="shrink-0">{action}</div> : null}
          </header>
        ) : null}
        {children}
      </div>
    </section>
  )
}
