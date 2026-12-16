'use client'

// Perf: the ONLY module that imports recharts. Dashboard/analytics load
// it via next/dynamic, so the ~412 KB raw / ~105 KB gzip recharts chunk
// (largest chunk in the 2026-12-16 build) stays off the admin first
// paint — KPI cards render first, charts stream in behind a same-height
// skeleton. Chart markup/styling is unchanged from the inline versions.
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid,
} from 'recharts'
import { formatINR } from '@/lib/money'
import {
  chartCursor, chartGridProps, chartSeries, chartTick, chartTooltipItemStyle,
  chartTooltipLabelStyle, chartTooltipStyle, compactINR,
} from './shared'

export interface DailyRevenuePoint {
  label: string
  date: string
  revenue: number
}

export interface StatusSlice {
  name: string
  value: number
  status: string
}

export interface TopMedicinePoint {
  name: string
  revenue: number
  qty: number
}

// Clevaro series only (see ./shared): forest bars/line over a lime wash.
const SERIES_COLOR = 'var(--sw-forest)'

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
    <div className="h-64 w-full" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid {...chartGridProps} />
          <XAxis dataKey="label" tick={chartTick} tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis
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
            formatter={(v: any) => [formatINR(Math.trunc(Number(v))), revenueLabel]}
          />
          <Bar dataKey="revenue" fill={SERIES_COLOR} radius={[8, 8, 0, 0]} maxBarSize={36} />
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
    <div className="h-64 w-full" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid {...chartGridProps} />
          <XAxis dataKey="label" tick={chartTick} tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis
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
            formatter={(v: any) => [formatINR(Math.trunc(Number(v))), revenueLabel]}
          />
          <Area
            type="monotone"
            dataKey="revenue"
            stroke={SERIES_COLOR}
            strokeWidth={3}
            fill="var(--sw-mint)" fillOpacity={0.9}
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
    <div className="h-64 w-full" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
        >
          <CartesianGrid stroke="var(--sw-hairline)" strokeDasharray="3 6" horizontal={false} />
          <XAxis
            type="number"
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
            formatter={(v: any, _n: any, p: any) => [formatINR(Math.trunc(Number(v))), revenueUnitsLabel(p?.payload?.qty || 0)]}
          />
          <Bar dataKey="revenue" fill={SERIES_COLOR} radius={[0, 8, 8, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function OrdersByStatusPieChart({
  data,
  ariaLabel,
}: {
  data: StatusSlice[]
  ariaLabel: string
}) {
  return (
    <div className="h-56 w-full" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            outerRadius={88}
            innerRadius={56}
            paddingAngle={2}
            cornerRadius={6}
            stroke="var(--sw-card)"
            strokeWidth={2}
          >
            {data.map((_, idx) => (
              <Cell key={idx} fill={chartSeries(idx).fill} fillOpacity={chartSeries(idx).fillOpacity} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={chartTooltipStyle}
            labelStyle={chartTooltipLabelStyle}
            itemStyle={chartTooltipItemStyle}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}
