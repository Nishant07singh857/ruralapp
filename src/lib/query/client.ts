'use client'

// React Query client with rural-connectivity defaults:
// - Data is expensive and connections drop: keep results around (gcTime
//   30 min), don't refetch on window focus, do refetch on reconnect.
// - Retry only transient failures (network / 5xx) with backoff, never 4xx
//   (a 400/401/403 will not fix itself and retries burn the user's data).
// - Mutations never auto-retry: a retried order-create could duplicate an
//   order on a flaky link; the user taps again instead.

import { QueryClient } from '@tanstack/react-query'

export function shouldRetry(failureCount: number, error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status
  if (typeof status === 'number' && status >= 400 && status < 500) return false
  return failureCount < 2
}

let sharedClient: QueryClient | null = null

export function makeQueryClient(): QueryClient {
  sharedClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 30 * 60_000,
        retry: shouldRetry,
        retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 15_000),
        refetchOnReconnect: true,
        refetchOnWindowFocus: false,
        networkMode: 'offlineFirst',
      },
      mutations: {
        retry: false,
        networkMode: 'offlineFirst',
      },
    },
  })
  return sharedClient
}

/**
 * Drop every cached query/mutation (HIGH 25). Called on logout and on
 * user switch so a shared device never serves the previous user's PHI
 * (orders/prescriptions/profile) from the in-memory cache. PHI keys are
 * also user-scoped (keys.ts) as defence in depth.
 */
export function clearQueryCache(): void {
  try {
    sharedClient?.clear()
  } catch { /* cache already gone */ }
}
