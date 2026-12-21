// Which external image URLs may go through the Next image optimizer.
// Keep in sync with images.remotePatterns in next.config.ts (audit
// item 44): an unconfigured host makes next/image throw at runtime,
// and an open `**` remotePattern would turn the server into an
// image-fetch proxy. Non-allowlisted photos render `unoptimized`
// (browser-direct) instead — see medicine-image.tsx.

const OPTIMIZED_HOST_SUFFIXES = ['.supabase.co', '.googleusercontent.com']
const OPTIMIZED_HOSTS = new Set(['storage.googleapis.com', 'firebasestorage.googleapis.com'])

export function isOptimizableImageUrl(url: string): boolean {
  if (url.startsWith('/')) return true // same-origin
  try {
    const { protocol, hostname } = new URL(url)
    if (protocol !== 'https:') return false
    return OPTIMIZED_HOSTS.has(hostname) || OPTIMIZED_HOST_SUFFIXES.some((s) => hostname.endsWith(s))
  } catch {
    return false
  }
}
