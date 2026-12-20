// StatHero — the focal metric block of a panel: big numeral + label + delta.
// Use ONCE per screen for the number that matters; feed it real records only.
// Not for: rows of equal stats (that reads boring) or fake fallback numbers.

import * as React from "react"

import { cn } from "@/lib/utils"
import { Sparkline } from "./sparkline"

const TONES = {
  cream: {
    card: "border-sw-hairline bg-sw-cream text-sw-ink",
    label: "text-sw-muted",
    sub: "text-sw-muted",
    chip: "bg-sw-mint text-sw-forest",
    spark: "forest" as const,
    glow: "bg-sw-lime/35",
  },
  mint: {
    card: "border-transparent bg-sw-mint text-sw-ink",
    // muted (not forest/75): the exact class flips in night mode,
    // an opacity variant of forest sinks into the dark mint field.
    label: "text-sw-muted",
    sub: "text-sw-muted",
    chip: "bg-sw-card text-sw-forest",
    spark: "forest" as const,
    glow: "bg-sw-lime/25",
  },
  forest: {
    card: "border-transparent bg-[linear-gradient(150deg,var(--sw-forest)_0%,var(--sw-forest-deep)_78%)] text-sw-cream",
    label: "text-sw-cream/75",
    sub: "text-sw-cream/80",
    chip: "bg-sw-lime/20 text-sw-lime",
    spark: "lime" as const,
    glow: "bg-sw-lime/25",
  },
} as const

function formatDelta(delta: number): string {
  const abs = Math.abs(delta)
  const text = Number.isInteger(abs) ? String(abs) : abs.toFixed(1)
  return `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${text}`
}

/**
 * Focal stat card: eyebrow label, huge tabular numeral, honest trend
 * pill, optional sparkline. The pill's arrow/colour come only from
 * the sign of `delta` — pass `deltaLabel` for the full pill text
 * (e.g. "+12% vs last week", already translated); without it the pill
 * shows the signed number with no invented unit. No `spark` = no
 * chart, never a fabricated series.
 */
export function StatHero({
  label,
  value,
  sub,
  delta,
  deltaLabel,
  spark,
  tone = "cream",
  icon,
  action,
  className,
}: {
  label: React.ReactNode
  value: React.ReactNode
  sub?: React.ReactNode
  delta?: number
  deltaLabel?: React.ReactNode
  spark?: number[]
  tone?: keyof typeof TONES
  icon?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  const t = TONES[tone]
  const dark = tone === "forest"
  const showDelta = delta != null && Number.isFinite(delta)
  const deltaTone = !showDelta
    ? ""
    : delta > 0
      ? dark
        ? "bg-sw-lime text-sw-forest"
        : "bg-sw-mint text-sw-forest"
      : delta < 0
        ? dark
          ? "bg-danger-bg text-danger-ink"
          : "bg-danger-bg text-destructive"
        : dark
          ? "bg-white/15 text-sw-cream"
          : "bg-sw-sage text-sw-muted"

  return (
    <section
      data-slot="stat-hero"
      className={cn(
        "sw-hover-lift relative min-w-0 overflow-hidden rounded-card border p-4 sm:p-5",
        t.card,
        className
      )}
    >
      {/* Soft corner glow + orbit ring: depth without shadow soup. */}
      <span aria-hidden="true" className={cn("pointer-events-none absolute -end-10 -top-14 size-40 rounded-full", t.glow)} />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -end-4 -top-8 size-24 rounded-full border",
          dark ? "border-sw-lime/25" : "border-sw-olive/20"
        )}
      />
      <div className="relative">
        <div className="flex flex-wrap items-start gap-3">
          {icon ? (
            <span
              aria-hidden="true"
              className={cn("flex size-10 shrink-0 items-center justify-center rounded-sheet [&>svg]:size-5", t.chip)}
            >
              {icon}
            </span>
          ) : null}
          <p className={cn("min-w-[6.5rem] flex-1 break-words pt-1 text-sm font-semibold leading-snug", t.label)}>
            {label}
          </p>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>

        <p className="sw-tabular mt-3 text-[clamp(1.75rem,6vw,2.375rem)] font-semibold leading-[1.05] tracking-[-0.02em] [overflow-wrap:anywhere]">
          {value}
        </p>

        {showDelta || sub ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            {showDelta ? (
              <span
                className={cn(
                  "sw-tabular inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-bold leading-tight",
                  deltaTone
                )}
              >
                <span aria-hidden="true">{delta > 0 ? "▲" : delta < 0 ? "▼" : "●"}</span>
                {deltaLabel ?? formatDelta(delta)}
              </span>
            ) : null}
            {sub ? (
              <span className={cn("min-w-0 text-sm leading-relaxed [overflow-wrap:anywhere]", t.sub)}>{sub}</span>
            ) : null}
          </div>
        ) : null}

        {spark && spark.length > 0 ? (
          <Sparkline data={spark} tone={t.spark} height={40} className="mt-4" />
        ) : null}
      </div>
    </section>
  )
}
