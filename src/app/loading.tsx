import { PublicRouteSkeleton } from '@/components/design/route-skeleton'

// Root fallback (auth + any route without its own loading.tsx):
// full-viewport skeleton, never a lone spinner on white.
export default function Loading() {
  return <PublicRouteSkeleton />
}
