'use client'

// Perf: the ONLY module that imports recharts. Dashboard/analytics load
// it via next/dynamic, so the ~412 KB raw / ~105 KB gzip recharts chunk
// (largest chunk in the 2026-12-16 build) stays off the admin first
// paint — KPI cards render first, charts stream in behind a same-height
// skeleton. Chart markup/styling is unchanged from the inline versions.
import { fmtNumber } from '@/components/app/common/format-date'
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid, ReferenceLine, LabelList,
} from 'recharts'
import { chartColors, chartAreaStops } from '@/components/design/chart-theme'
import { formatINR } from '@/lib/money'
import {
  chartCursor, chartGridProps, chartSeries, chartTick, chartTooltipItemStyle,
  chartTooltipLabelStyle, chartTooltipStyle, compactINR,
} from './shared'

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

// Clevaro series only (see ./shared): forest bars/line over a lime wash.
const SERIES_COLOR = 'var(--sw-forest)'

const cleanRevenue = <T extends { revenue: number }>(rows: T[]): T[] =>
  (Array.isArray(rows) ? rows : []).filter(Boolean).map((d) => ({ ...d, revenue: Number.isFinite(d.revenue) ? d.revenue : 0 }))

export function DailyRevenueBarChart({
  data,
  ariaLabel,
  revenueLabel,
}: {
  data: DailyRevenuePoint[]
  ariaLabel: string
  revenueLabel: string
}) {
  return (
    <div className="h-64 w-full min-w-0 overflow-hidden" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={cleanRevenue(data)} margin={{ top: 24, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="sw-rev-bar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={chartColors.forest} />
              <stop offset="100%" stopColor={chartColors.olive} />
            </linearGradient>
          </defs>
          <CartesianGrid {...chartGridProps} />
          <XAxis dataKey="label" tick={chartTick} tickLine={false} axisLine={false} tickMargin={8} interval={0} tickFormatter={(v: unknown) => String(v).split(' ')[0]} />
          <YAxis
            domain={[0, 'auto']}
            tick={chartTick}
            tickLine={false}
            axisLine={false}
            width={56}
            tickFormatter={(v) => compactINR(Number(v))}
          />
          <Tooltip
            cursor={chartCursor}
            contentStyle={chartTooltipStyle}
            labelStyle={chartTooltipLabelStyle}
            itemStyle={chartTooltipItemStyle}
            formatter={(v: any) => [formatINR(Math.trunc(Number.isFinite(Number(v)) ? Number(v) : 0)), revenueLabel]}
          />
          {data.length > 1 && (
            <ReferenceLine
              y={cleanRevenue(data).reduce((a, d) => a + d.revenue, 0) / Math.max(1, data.length)}
              stroke={chartColors.olive}
              strokeDasharray="4 4"
            />
          )}
          <Bar dataKey="revenue" fill="url(#sw-rev-bar)" radius={[8, 8, 0, 0]} maxBarSize={36} animationDuration={300}>
            {cleanRevenue(data).map((d, i) => (
              <Cell key={i} fillOpacity={d.revenue === Math.max(0, ...cleanRevenue(data).map((x) => x.revenue)) ? 1 : 0.72} />
            ))}
            <LabelList
              dataKey="revenue"
              position="top"
              formatter={(v: any) => compactINR(Number(v))}
              style={{ fontSize: 12, fontWeight: 700, fill: 'var(--sw-forest)' }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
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
  return (
    <div className="h-64 w-full min-w-0 overflow-hidden" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={cleanRevenue(data)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="sw-rev-area" x1="0" y1="0" x2="0" y2="1">
              {chartAreaStops(chartColors.forest).map((stop) => (
                <stop key={stop.offset} {...stop} />
              ))}
            </linearGradient>
          </defs>
          <CartesianGrid {...chartGridProps} />
          <XAxis dataKey="label" tick={chartTick} tickLine={false} axisLine={false} tickMargin={8} interval={0} tickFormatter={(v: unknown) => String(v).split(' ')[0]} />
          <YAxis
            domain={[0, 'auto']}
            tick={chartTick}
            tickLine={false}
            axisLine={false}
            width={56}
            tickFormatter={(v) => compactINR(Number(v))}
          />
          <Tooltip
            cursor={{ stroke: 'var(--sw-olive)', strokeWidth: 1, strokeDasharray: '3 3' }}
            contentStyle={chartTooltipStyle}
            labelStyle={chartTooltipLabelStyle}
            itemStyle={chartTooltipItemStyle}
            formatter={(v: any) => [formatINR(Math.trunc(Number.isFinite(Number(v)) ? Number(v) : 0)), revenueLabel]}
          />
          <Area
            type="monotone"
            dataKey="revenue"
            stroke={SERIES_COLOR}
            strokeWidth={3}
            fill="url(#sw-rev-area)" fillOpacity={1} animationDuration={300}
            dot={false}
            activeDot={{ r: 5, fill: 'var(--sw-forest)', stroke: 'var(--sw-cream)', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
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
  return (
    <div className="h-64 w-full min-w-0 overflow-hidden" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={cleanRevenue(data)}
          layout="vertical"
          margin={{ top: 8, right: 64, left: 0, bottom: 0 }}
        >
          <CartesianGrid stroke="var(--sw-hairline)" strokeDasharray="3 6" horizontal={false} />
          <XAxis
            type="number"
            domain={[0, 'auto']}
            tick={chartTick}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={(v) => compactINR(Number(v))}
          />
          <YAxis
            type="category"
            dataKey="name"
            tick={{ ...chartTick, fill: 'var(--sw-ink)' }}
            tickLine={false}
            axisLine={false}
            width={104}
          />
          <Tooltip
            cursor={chartCursor}
            contentStyle={chartTooltipStyle}
            labelStyle={chartTooltipLabelStyle}
            itemStyle={chartTooltipItemStyle}
            formatter={(v: any, _n: any, p: any) => [formatINR(Math.trunc(Number.isFinite(Number(v)) ? Number(v) : 0)), revenueUnitsLabel(Number.isFinite(p?.payload?.qty) ? p.payload.qty : 0)]}
          />
          <defs>
            <linearGradient id="sw-top-bar" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={chartColors.olive} />
              <stop offset="100%" stopColor={chartColors.forest} />
            </linearGradient>
          </defs>
          <Bar dataKey="revenue" fill="url(#sw-top-bar)" radius={[0, 8, 8, 0]} maxBarSize={22} animationDuration={300}>
            <LabelList
              dataKey="revenue"
              position="right"
              formatter={(v: any) => compactINR(Number(v))}
              style={{ fontSize: 12, fontWeight: 700, fill: 'var(--sw-forest)' }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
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
  return (
    <div className="h-56 w-full min-w-0 overflow-hidden" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={clean}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            outerRadius={88}
            innerRadius={56}
            paddingAngle={2}
            animationDuration={300}
            cornerRadius={6}
            stroke="var(--sw-card)"
            strokeWidth={2}
          >
            {clean.map((_, idx) => (
              <Cell key={idx} fill={chartSeries(idx).fill} fillOpacity={chartSeries(idx).fillOpacity} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={chartTooltipStyle}
            labelStyle={chartTooltipLabelStyle}
            itemStyle={chartTooltipItemStyle}
          />
          <text x="50%" y="47%" textAnchor="middle" dominantBaseline="middle" fontSize={18} fontWeight={700} fill={chartColors.forest}>
            {fmtNumber(total)}
          </text>
          {centerLabel ? (
            <text x="50%" y="58%" textAnchor="middle" dominantBaseline="middle" fontSize={11} fontWeight={600} fill={chartColors.muted}>
              {centerLabel}
            </text>
          ) : null}
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}
