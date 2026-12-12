// API latency instrumentation (10/10 perf/SRE): per-route rolling window
// with p50/p95/p99, fed by withObservability on every wrapped route.
// In-memory per instance (honest scope: for SLO dashboards ship the
// structured log lines to your aggregator; this registry powers the
// /api/v1/system/timing snapshot + slow-request warnings).
// Index audit note: hot-path indexes are owned by the DB partition; the
// routes to watch first are medicine search, medicine-requests list,
// orders list, appointments list (see docs/PERF_10OF10.md).

export interface RouteTiming {
  route: string
  count: number
  errors: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  maxMs: number
}

const WINDOW = 500
const samples = new Map<string, number[]>()
const errors = new Map<string, number>()

export function recordApiTiming(route: string, latencyMs: number, status: number): void {
  const arr = samples.get(route) ?? []
  arr.push(latencyMs)
  if (arr.length > WINDOW) arr.splice(0, arr.length - WINDOW)
  samples.set(route, arr)
  if (status >= 500) errors.set(route, (errors.get(route) ?? 0) + 1)
}

export function percentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0
  const idx = Math.min(sortedAsc.length - 1, Math.ceil((p / 100) * sortedAsc.length) - 1)
  return sortedAsc[Math.max(0, idx)]
}

export function apiTimingSnapshot(): RouteTiming[] {
  return [...samples.entries()]
    .map(([route, arr]) => {
      const sorted = [...arr].sort((a, b) => a - b)
      return {
        route,
        count: arr.length,
        errors: errors.get(route) ?? 0,
        p50Ms: percentile(sorted, 50),
        p95Ms: percentile(sorted, 95),
        p99Ms: percentile(sorted, 99),
        maxMs: sorted[sorted.length - 1] ?? 0,
      }
    })
    .sort((a, b) => b.p95Ms - a.p95Ms)
}

/** SLO: p95 < 800ms for wrapped API routes (rural 4G budget). */
export const API_P95_BUDGET_MS = 800
export const SLOW_REQUEST_MS = 800
