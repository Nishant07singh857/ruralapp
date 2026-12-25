// ProgressRing — circular % ring for one completion metric (adherence, setup).
// Use when a single bounded percentage is the story; label it with t() text.
// Not for: unbounded counts (StatHero) or multi-series data (charts).

import * as React from "react"

import { cn } from "@/lib/utils"

const TONES = {
  forest: "#0b3b36",
  olive: "#8a6414",
  lime: "#e8c476",
} as const

/**
 * Animated progress ring with a focal centre numeral. `value` is
 * clamped to 0–100; the centre shows `label` (defaults to the rounded
 * percent) with an optional `sub` beneath. Exposed as a real
 * progressbar to assistive tech. On a forest field use tone="lime";
 * on cream/mint use forest/olive (lime alone fails contrast there).
 */
export function ProgressRing({
  value,
  size = 88,
  stroke = 10,
  label,
  sub,
  tone = "forest",
  className,
}: {
  /** 0–100. */
  value: number
  size?: number
  stroke?: number
  label?: React.ReactNode
  sub?: React.ReactNode
  tone?: keyof typeof TONES
  className?: string
}) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0))
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const offset = c * (1 - clamped / 100)

  return (
    <div className="flex shrink-0 flex-col items-center gap-1.5">
    <div
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={typeof label === "string" ? label : undefined}
      className={cn("relative shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="block -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--sw-hairline)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={TONES[tone]}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className="sw-ring-arc"
          style={
            {
              "--sw-ring-c": c,
              "--sw-ring-o": offset,
            } as React.CSSProperties
          }
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-2 text-center">
        <span
          className="sw-tabular max-w-full font-semibold leading-none tracking-tight"
          style={{ fontSize: Math.max(16, Math.round(size * 0.23)) }}
        >
          {label ?? `${Math.round(clamped)}%`}
        </span>
      </div>
    </div>
    {sub ? (
      <span className="max-w-[9.5rem] break-words text-center text-sm leading-snug text-muted-foreground">{sub}</span>
    ) : null}
    </div>
  )
}
