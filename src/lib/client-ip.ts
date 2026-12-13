// Client IP for rate-limit keys.
//
// x-forwarded-for is a chain: leftmost entries are client-supplied
// (spoofable); each trusted proxy appends the peer it actually saw.
// With N trusted appending proxies the real client is at index len-N
// (default N=1: Render edge / Caddy — rightmost entry, so a spoofed
// prefix cannot mint fresh rate-limit buckets). Set
// TRUSTED_PROXY_HOPS=2 behind Render+Caddy, 0 only when the app is
// directly exposed and the header is ignored by design.
export function clientIp(headers: Headers): string {
  const fwd = headers.get('x-forwarded-for')
  if (fwd) {
    const parts = fwd.split(',').map((p) => p.trim()).filter(Boolean)
    if (parts.length > 0) {
      const hops =
        process.env.TRUSTED_PROXY_HOPS === undefined
          ? 1
          : Math.max(0, Number(process.env.TRUSTED_PROXY_HOPS) || 0)
      return parts[Math.max(0, parts.length - Math.max(1, hops))]
    }
  }
  const real = headers.get('x-real-ip')
  if (real) return real.trim()
  return 'anon'
}
