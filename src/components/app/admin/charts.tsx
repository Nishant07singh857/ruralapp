'use client'

// Admin charts — hand-rolled SVG/CSS (senior-tester fix 2026-12-28).
// recharts shipped a ~108 KB gzip chunk for four simple admin charts
// and pushed total JS over the bundle budget; these render the same
// data with no library. Props unchanged from the recharts versions.
import { fmtNumber } from '@/components/app/common/format-date'
import { chartColors } from '@/components/design/chart-theme'
import { chartSeries, compactINR } from './shared'

interface DailyRevenuePoint {
  label: string
  date: string
  revenue: number
}

interface StatusSlice {
  name: string
  value: number
  status: string
}

interface TopMedicinePoint {
  name: string
  revenue: number
  qty: number
}

const cleanRevenue = <T extends { revenue: number }>(rows: T[]): T[] =>
  (Array.isArray(rows) ? rows : []).filter(Boolean).map((d) => ({ ...d, revenue: Number.isFinite(d.revenue) ? d.revenue : 0 }))

const dayLabel = (label: string) => String(label).split(' ')[0]

export function DailyRevenueBarChart({
  data,
  ariaLabel,
  revenueLabel,
}: {
  data: DailyRevenuePoint[]
  ariaLabel: string
  revenueLabel: string
}) {
  const rows = cleanRevenue(data)
  const max = Math.max(1, ...rows.map((d) => d.revenue))
  return (
    <div className="flex h-64 w-full min-w-0 items-end gap-2 overflow-hidden px-1 pt-6" role="img" aria-label={`${ariaLabel}: ${rows.map((d) => `${dayLabel(d.label)} ${compactINR(d.revenue)}`).join(', ')}`}>
      {rows.map((d) => (
        <div key={d.date} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${d.label} · ${revenueLabel} ${compactINR(d.revenue)}`}>
          <span className="text-[12px] font-bold tabular-nums text-sw-forest dark:text-sw-lime">{d.revenue > 0 ? compactINR(d.revenue) : ''}</span>
          <span
            aria-hidden
            className="w-full max-w-9 rounded-t-lg bg-gradient-to-b from-[#0b3b36] to-[#8a6414] dark:from-[#e8c476] dark:to-[#8a6414]"
            style={{ height: `${Math.max(d.revenue > 0 ? 4 : 1, (d.revenue / max) * 72)}%`, opacity: d.revenue === max ? 1 : 0.72 }}
          />
          <span className="max-w-full truncate text-[12px] font-medium text-sw-muted">{dayLabel(d.label)}</span>
        </div>
      ))}
    </div>
  )
}

export function RevenueAreaChart({
  data,
  ariaLabel,
  revenueLabel,
}: {
  data: DailyRevenuePoint[]
  ariaLabel: string
  revenueLabel: string
}) {
  const rows = cleanRevenue(data)
  const max = Math.max(1, ...rows.map((d) => d.revenue))
  const W = 640
  const H = 220
  const pad = 8
  const pts = rows.map((d, i) => {
    const x = rows.length <= 1 ? W / 2 : pad + (i / (rows.length - 1)) * (W - pad * 2)
    const y = H - 24 - (d.revenue / max) * (H - 56)
    return [x, y] as const
  })
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const area = pts.length ? `${pad},${H - 24} ${line} ${W - pad},${H - 24}` : ''
  return (
    <div className="h-64 w-full min-w-0 overflow-hidden" role="img" aria-label={`${ariaLabel}: ${rows.map((d) => `${dayLabel(d.label)} ${compactINR(d.revenue)}`).join(', ')}`}>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id="sw-rev-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={chartColors.forest} stopOpacity="0.32" />
            <stop offset="100%" stopColor={chartColors.forest} stopOpacity="0.04" />
          </linearGradient>
        </defs>
        {area ? <polygon points={area} fill="url(#sw-rev-area)" /> : null}
        {line ? <polyline points={line} fill="none" stroke={chartColors.forest} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
        {pts.map(([x, y], i) => (
          <circle key={rows[i].date} cx={x} cy={y} r="4" fill={chartColors.forest} stroke="var(--sw-cream)" strokeWidth="2">
            <title>{`${rows[i].label} · ${revenueLabel} ${compactINR(rows[i].revenue)}`}</title>
          </circle>
        ))}
      </svg>
      <div aria-hidden className="-mt-6 flex justify-between gap-1 px-1 text-[12px] font-medium text-sw-muted">
        {rows.map((d) => <span key={d.date} className="min-w-0 truncate">{dayLabel(d.label)}</span>)}
      </div>
    </div>
  )
}

export function TopMedicinesBarChart({
  data,
  ariaLabel,
  revenueUnitsLabel,
}: {
  data: TopMedicinePoint[]
  ariaLabel: string
  revenueUnitsLabel: (qty: number) => string
}) {
  const rows = cleanRevenue(data)
  const max = Math.max(1, ...rows.map((d) => d.revenue))
  return (
    <div className="flex h-64 w-full min-w-0 flex-col justify-center gap-3 overflow-hidden" role="img" aria-label={ariaLabel}>
      {rows.map((d) => (
        <div key={d.name} className="flex items-center gap-3" title={`${d.name} · ${compactINR(d.revenue)} · ${revenueUnitsLabel(d.qty)}`}>
          <span className="w-28 shrink-0 truncate text-[13px] font-medium text-sw-ink dark:text-sw-cream sm:w-36">{d.name}</span>
          <span aria-hidden className="h-5 min-w-0 flex-1 overflow-hidden rounded-full bg-sw-sage dark:bg-white/10">
            <span className="block h-full rounded-full bg-gradient-to-r from-[#8a6414] to-[#0b3b36] dark:from-[#8a6414] dark:to-[#e8c476]" style={{ width: `${Math.max(2, (d.revenue / max) * 100)}%` }} />
          </span>
          <span className="w-16 shrink-0 text-end text-[12px] font-bold tabular-nums text-sw-forest dark:text-sw-lime">{compactINR(d.revenue)}</span>
        </div>
      ))}
    </div>
  )
}

export function OrdersByStatusPieChart({
  data,
  ariaLabel,
  centerLabel,
}: {
  data: StatusSlice[]
  ariaLabel: string
  centerLabel?: string
}) {
  const clean = (Array.isArray(data) ? data : []).filter((d) => d && Number.isFinite(d.value) && d.value > 0)
  const total = clean.reduce((a, d) => a + d.value, 0)
  const R = 72
  const C = 2 * Math.PI * R
  const segments = clean.map((d, idx) => {
    const frac = total > 0 ? d.value / total : 0
    const start = clean.slice(0, idx).reduce((a, s) => a + (total > 0 ? s.value / total : 0) * C, 0)
    return { ...d, idx, dash: Math.max(0, frac * C - 3), gap: C - Math.max(0, frac * C - 3), start }
  })
  return (
    <div className="relative mx-auto h-56 w-56 min-w-0" role="img" aria-label={`${ariaLabel}: ${clean.map((d) => `${d.name} ${fmtNumber(d.value)}`).join(', ')}`}>
      <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="100" cy="100" r={R} fill="none" stroke="var(--sw-sage)" strokeWidth="30" />
        {segments.map((d) => (
          <circle
            key={d.status || d.name}
            cx="100"
            cy="100"
            r={R}
            fill="none"
            stroke={chartSeries(d.idx).fill}
            strokeOpacity={chartSeries(d.idx).fillOpacity}
            strokeWidth="30"
            strokeDasharray={`${d.dash} ${d.gap}`}
            strokeDashoffset={-d.start}
          >
            <title>{`${d.name}: ${fmtNumber(d.value)}`}</title>
          </circle>
        ))}
      </svg>
      <div aria-hidden className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[18px] font-bold tabular-nums text-sw-forest dark:text-sw-cream">{fmtNumber(total)}</span>
        {centerLabel ? <span className="max-w-24 text-[12px] font-semibold leading-tight text-sw-muted">{centerLabel}</span> : null}
      </div>
    </div>
  )
}
