'use client'

// Mount point (worker A owns layout): wrap the app shell in
// <QueryProvider> in src/app/layout.tsx (or app-shell) ABOVE any component
// using src/lib/query hooks. One QueryClient per browser session — created
// lazily in state so it is never shared across SSR requests.

import * as React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { makeQueryClient } from '@/lib/query/client'

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(makeQueryClient)
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

export default QueryProvider
