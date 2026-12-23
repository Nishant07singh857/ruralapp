// Client IP for rate-limit keys.
//
// x-forwarded-for is a chain: leftmost entries are client-supplied
// (spoofable); each trusted proxy appends the peer it actually saw.
// With N trusted appending proxies the real client is at index len-N
// (default N=1: Render edge / Caddy — rightmost entry, so a spoofed
// prefix cannot mint fresh rate-limit buckets). Set
// TRUSTED_PROXY_HOPS=2 behind Render+Caddy. TRUSTED_PROXY_HOPS=0 means
// the app is directly exposed: NO proxy header is trusted — both
// x-forwarded-for and x-real-ip are client-supplied then, so they are
// ignored entirely and every caller shares the 'anon' bucket (honest
// degradation; per-account limits still apply). A garbage value falls
// back to the default 1 rather than silently trusting the whole chain.
export function trustedProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim()
  if (raw === undefined || raw === '') return 1
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0) return 1
  return n
}

export function clientIp(headers: Headers): string {
  const hops = trustedProxyHops()
  if (hops === 0) return 'anon'
  const fwd = headers.get('x-forwarded-for')
  if (fwd) {
    const parts = fwd.split(',').map((p) => p.trim()).filter(Boolean)
    if (parts.length > 0) {
      return parts[Math.max(0, parts.length - hops)]
    }
  }
  const real = headers.get('x-real-ip')
  if (real) return real.trim()
  return 'anon'
}
