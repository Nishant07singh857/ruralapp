// chart-theme — shared recharts styling (Clevaro series colours, axis, tooltip).
// Use for EVERY chart so panels match; spread the *Props onto recharts parts.
// Not for: one-off chart colours — add a series colour here instead.

import type * as React from "react"

/**
 * Recharts theme for the Clevaro palette. Panel charts import these
 * instead of hand-rolling hexes, so every chart shares one voice:
 * forest first series, olive second, functional hues only after that,
 * hairline grid, pill tooltip, muted tabular axis ticks.
 *
 * Usage:
 *   <CartesianGrid {...chartGridProps} />
 *   <XAxis {...chartAxisProps} dataKey="day" />
 *   <YAxis {...chartAxisProps} />
 *   <Tooltip {...chartTooltipProps} />
 *   <Area stroke={chartColors.forest} fill="url(#g)" />
 *   <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
 *     {chartAreaStops(chartColors.forest).map(s => <stop key={s.offset} {...s} />)}
 *   </linearGradient></defs>
 */
export const chartColors = {
  forest: "#0b3b36",
  forestDeep: "#072a26",
  olive: "#8a6414",
  lime: "#e8c476",
  cream: "#faf7f0",
  mint: "#e3efe7",
  sage: "#edf3ec",
  hairline: "#dce5da",
  ink: "#10201b",
  muted: "#55665a",
  /** Functional data hues (data-viz exception, kept off brand surfaces). */
  clay: "#b5502a",
  sky: "#1d5c8a",
  teal: "#147a6a",
  amber: "#8a5a12",
  danger: "#b3261e",
} as const

/** Series order: brand greens first, functional hues after. */
export const chartSeries: string[] = [
  chartColors.forest,
  chartColors.olive,
  chartColors.clay,
  chartColors.sky,
  chartColors.teal,
  chartColors.amber,
]

export const chartTooltipStyle: React.CSSProperties = {
  backgroundColor: "#ffffff",
  border: `1px solid ${chartColors.hairline}`,
  borderRadius: 16,
  boxShadow: "0 16px 40px -20px rgb(11 59 54 / 0.28)",
  color: chartColors.ink,
  fontSize: 14,
  lineHeight: 1.45,
  padding: "10px 14px",
  fontVariantNumeric: "tabular-nums",
}

export const chartTooltipProps = {
  contentStyle: chartTooltipStyle,
  labelStyle: {
    color: chartColors.muted,
    fontWeight: 600,
    marginBottom: 4,
  } as React.CSSProperties,
  itemStyle: { color: chartColors.ink, padding: "1px 0" } as React.CSSProperties,
  cursor: { fill: chartColors.mint, fillOpacity: 0.55, stroke: chartColors.hairline },
} as const

export const chartAxisProps = {
  tick: { fill: chartColors.muted, fontSize: 14 },
  axisLine: false,
  tickLine: false,
  tickMargin: 8,
} as const

export const chartGridProps = {
  stroke: chartColors.hairline,
  strokeDasharray: "3 6",
  vertical: false,
} as const

export const chartLegendProps = {
  iconType: "circle",
  iconSize: 8,
  wrapperStyle: {
    fontSize: 14,
    color: chartColors.muted,
    paddingTop: 8,
  } as React.CSSProperties,
} as const

/** Gradient stops for an area wash under a line of `color`. */
export function chartAreaStops(color: string) {
  return [
    { offset: "0%", stopColor: color, stopOpacity: 0.3 },
    { offset: "100%", stopColor: color, stopOpacity: 0.03 },
  ]
}

/** Shared line/area stroke treatment. */
export const chartLineProps = {
  strokeWidth: 2.5,
  dot: false,
  activeDot: { r: 5, strokeWidth: 2, stroke: "#ffffff" },
  type: "monotone",
} as const
