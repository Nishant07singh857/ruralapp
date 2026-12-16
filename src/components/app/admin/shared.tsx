'use client'

import * as React from 'react'

/**
 * Admin Panel Premium V2 — shared presentation system (Clevaro tokens
 * only: cream #F7F8F1, mint #EAF1E1, forest #0B3D2A, lime #C6E88A,
 * olive #5A7A4A, ink #12211A). Presentation only: no data fetching, no
 * handlers beyond what callers pass in.
 *
 * AA notes: olive text on mint is 4.21:1 and on sage 4.35:1 — both fail
 * AA for body/caption text, so mint/sage surfaces carry forest text
 * (10.59:1 / 10.95:1). Lime is a fill with forest text, never text on
 * cream/mint.
 */

/** Showcase KPI scale (mockup x1.28): label 13 uppercase, value 30 bold, sub 14 bold. */
export const kLabelClass =
  'text-[13px] font-bold uppercase tracking-[0.06em] text-sw-muted'
export const kValClass =
  'text-3xl font-bold tracking-tight tabular-nums text-sw-forest'
export const kSubClass = 'text-sm font-bold text-sw-muted'

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'

/** Clickable ledger card: press motion + visible keyboard focus. */
export const ledgerCardClass = `pressable cursor-pointer transition-colors duration-200 ease-out hover:border-sw-olive/60 hover:bg-sw-sage/60 ${focusRing}`

/* ---------------- Charts (recharts, Clevaro-styled) ---------------- */

/**
 * Series palette in token order. Sage/hairline slices disappear on a
 * white card, so later series reuse forest/olive at lower opacity —
 * still distinguishable, still tokens only. Pair with the ledger
 * legend below (word + value + share), never colour alone.
 */
export const CHART_SERIES: { fill: string; fillOpacity: number }[] = [
  { fill: 'var(--sw-forest)', fillOpacity: 1 },
  { fill: 'var(--sw-olive)', fillOpacity: 1 },
  { fill: 'var(--sw-lime)', fillOpacity: 1 },
  { fill: 'var(--sw-muted)', fillOpacity: 1 },
  { fill: 'var(--sw-forest-deep)', fillOpacity: 1 },
  { fill: 'var(--sw-olive)', fillOpacity: 0.55 },
  { fill: 'var(--sw-forest)', fillOpacity: 0.45 },
  { fill: 'var(--sw-muted)', fillOpacity: 0.55 },
]

export const chartSeries = (i: number) => CHART_SERIES[i % CHART_SERIES.length]

/** Axis ticks: 13px floor (captions ≥13), muted ink, no tick lines. */
export const chartTick = { fontSize: 13, fill: 'var(--sw-muted)' } as const

/** Clean grid: horizontal hairlines only, dashed, no chart junk. */
export const chartGridProps = {
  stroke: 'var(--sw-hairline)',
  strokeDasharray: '3 6',
  vertical: false,
} as const

export const chartCursor = { fill: 'var(--sw-sage)', opacity: 0.7 } as const

/** Stripe-style tooltip: forest pill, cream text, lime label. */
export const chartTooltipStyle: React.CSSProperties = {
  background: 'var(--sw-forest)',
  border: 'none',
  borderRadius: 16,
  padding: '10px 14px',
  fontSize: 13,
  color: 'var(--sw-cream)',
  boxShadow: '0 12px 32px -16px rgb(7 39 28 / 0.45)',
}
export const chartTooltipLabelStyle: React.CSSProperties = {
  color: 'var(--sw-lime)',
  fontWeight: 600,
  marginBottom: 2,
}
export const chartTooltipItemStyle: React.CSSProperties = {
  color: 'var(--sw-cream)',
  fontVariantNumeric: 'tabular-nums',
}

/** Compact axis money (paise in): ₹500 / ₹1.2k / ₹3.4L — plot stays wide at 320px. */
export function compactINR(paise: number): string {
  const rupees = paise / 100
  const abs = Math.abs(rupees)
  const sign = rupees < 0 ? '-' : ''
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(1).replace(/\.0$/, '')}L`
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `${sign}₹${Math.round(abs)}`
}

/**
 * Ledger legend for donut/pie charts: dot + word + value + share, one
 * row per slice. Replaces the default recharts legend (11px, colour
 * alone) with Zerodha-style readable rows at every width.
 */
export function PieLedgerLegend({
  data,
}: {
  data: { name: string; value: number }[]
}) {
  const total = data.reduce((sum, d) => sum + d.value, 0)
  return (
    <ul className="mt-2 divide-y divide-sw-hairline">
      {data.map((d, i) => (
        <li
          key={`${d.name}-${i}`}
          className="flex min-h-12 items-center gap-3 py-1.5 text-base"
        >
          <span
            aria-hidden
            className="size-3 shrink-0 rounded-full"
            style={{
              background: chartSeries(i).fill,
              opacity: chartSeries(i).fillOpacity,
            }}
          />
          <span className="min-w-0 flex-1 break-words text-sw-ink">{d.name}</span>
          <span className="shrink-0 font-bold tabular-nums text-sw-forest">
            {d.value.toLocaleString('en-IN')}
          </span>
          <span className="w-14 shrink-0 text-end text-sm font-bold tabular-nums text-sw-muted">
            {total > 0 ? `${((d.value / total) * 100).toFixed(1)}%` : '—'}
          </span>
        </li>
      ))}
    </ul>
  )
}
