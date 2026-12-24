// Sparkline — tiny inline trend line from REAL data points only.
// Use beside a StatHero number to show direction; needs >=2 real points.
// Not for: invented/flat placeholder trends or labelled analysis (charts).

import * as React from "react"

import { cn } from "@/lib/utils"

const TONES = {
  forest: "#0b3d2a",
  olive: "#5a7a4a",
  lime: "#c6e88a",
} as const

/**
 * Pure-SVG sparkline: smooth curve, gradient area wash, haloed last
 * point, CSS draw-in. No chart lib, no JS state — safe in server
 * components and cheap on low-end Android.
 *
 * Honesty rules: renders exactly the series passed (flat series stay
 * flat, a single point is a dot on a baseline, empty data is just the
 * baseline). It never invents points. Decorative by default — the
 * number beside it carries the meaning; pass `label` to expose it to
 * assistive tech as an image with that description.
 */
export function Sparkline({
  data,
  height = 56,
  tone = "forest",
  className,
  label,
}: {
  data: number[]
  height?: number
  tone?: keyof typeof TONES
  className?: string
  /** Accessible description; omit to keep the sparkline decorative. */
  label?: string
}) {
  const rawId = React.useId().replace(/[^a-zA-Z0-9]/g, "")
  const gradId = `sw-spark-${rawId}`
  // Forest line must flip to lime on the dark night field; hex cannot,
  // currentColor + a dark: text class can.
  const color = tone === "forest" ? "currentColor" : TONES[tone]

  const W = 120
  const H = 48
  const PAD = 4
  const clean = data.filter((n) => Number.isFinite(n))

  let line = ""
  let area = ""
  let last: { x: number; y: number } | null = null

  if (clean.length === 1) {
    last = { x: W - PAD, y: H / 2 }
    line = `M ${PAD} ${H / 2} L ${W - PAD} ${H / 2}`
  } else if (clean.length > 1) {
    const min = Math.min(...clean)
    const max = Math.max(...clean)
    const span = max - min || 1
    const pts = clean.map((v, i) => ({
      x: PAD + (i / (clean.length - 1)) * (W - PAD * 2),
      // Flat series sit mid-height instead of hugging an edge.
      y: max === min ? H / 2 : H - PAD - ((v - min) / span) * (H - PAD * 2),
    }))
    // Catmull-Rom → cubic bezier for a hand-drawn, non-blocky curve.
    line = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)]
      const p1 = pts[i]
      const p2 = pts[i + 1]
      const p3 = pts[Math.min(pts.length - 1, i + 2)]
      const c1x = p1.x + (p2.x - p0.x) / 6
      const c1y = p1.y + (p2.y - p0.y) / 6
      const c2x = p2.x - (p3.x - p1.x) / 6
      const c2y = p2.y - (p3.y - p1.y) / 6
      line += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
    }
    area = `${line} L ${pts[pts.length - 1].x.toFixed(2)} ${H} L ${pts[0].x.toFixed(2)} ${H} Z`
    last = pts[pts.length - 1]
  }

  return (
    <div
      className={cn("relative w-full min-w-0", tone === "forest" && "text-[#0b3d2a] dark:text-[#c6e88a]", className)}
      style={{ height }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="block h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line x1={PAD} y1={H - 1} x2={W - PAD} y2={H - 1} stroke="var(--sw-hairline)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {area ? <path d={area} fill={`url(#${gradId})`} className="sw-area-in" /> : null}
        {line ? (
          <path
            d={line}
            fill="none"
            stroke={color}
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            pathLength={1}
            className="sw-draw"
          />
        ) : (
          <line
            x1={PAD}
            y1={H / 2}
            x2={W - PAD}
            y2={H / 2}
            stroke={color}
            strokeOpacity="0.35"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="1 6"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {last ? (
        // HTML dot (not SVG) so preserveAspectRatio="none" can't squash it.
        <span
          aria-hidden="true"
          className="sw-pop absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-4"
          style={{
            left: `${(last.x / W) * 100}%`,
            top: `${(last.y / H) * 100}%`,
            backgroundColor: color,
            // @ts-expect-error CSS custom property for the halo ring
            "--tw-ring-color": `${color}33`,
          }}
        />
      ) : null}
    </div>
  )
}
