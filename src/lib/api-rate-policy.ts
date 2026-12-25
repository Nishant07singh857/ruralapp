// Global API rate-limit policy (audit C-H04: GETs were unlimited).
// Pure decision function consumed by src/proxy.ts; per-route
// withRateLimit limits stay stricter on top for auth/OTP/AI.
//
// Ceilings (per IP, per minute, env-tunable):
//   mutating methods        API_MUTATION_RATE_LIMIT        default 120
//   GET/HEAD (general)      API_GET_RATE_LIMIT             default 300
//   GET public catalogue    API_PUBLIC_GET_RATE_LIMIT      default 120
//     (medicines/search, pharmacies, doctors, labs, checkout/fees —
//      the scraping surface)
// Exempt: webhooks + cron-secret system routes + health (signature/
// secret authenticated, provider IPs must not be throttled into retry
// storms) and the realtime SSE stream (long-lived; it has its own
// connection caps in the route).
//
// Backend honesty: counters live in Redis when REDIS_URL is set
// (shared across instances), otherwise in-process memory — correct for
// one instance, multiplied by instance count in a fleet. Set
// RATE_LIMIT_REQUIRE_REDIS=1 in multi-instance production to fail
// closed instead (see src/lib/rate-limit.ts).

export interface ApiRatePolicy {
  bucket: string
  limit: number
  windowSec: number
}

const EXEMPT = [
  /^\/api\/v1\/payments\/webhook$/,
  /^\/api\/v1\/subscriptions\/webhook$/,
  /^\/api\/v1\/insurance\/callback$/,
  /^\/api\/v1\/system\//,
  /^\/api\/v1\/health$/,
  /^\/api\/v1\/realtime\/stream$/,
]

const PUBLIC_CATALOGUE_GET = [
  /^\/api\/v1\/medicines(\/search)?$/,
  /^\/api\/v1\/pharmacies$/,
  /^\/api\/v1\/doctors$/,
  /^\/api\/v1\/labs$/,
  /^\/api\/v1\/checkout\/fees$/,
]

function envLimit(name: string, fallback: number): number {
  const n = Number(process.env[name])
  return Number.isSafeInteger(n) && n >= 1 ? n : fallback
}

export function apiRatePolicy(method: string, pathname: string): ApiRatePolicy | null {
  if (!pathname.startsWith('/api/')) return null
  if (EXEMPT.some((re) => re.test(pathname))) return null
  const m = method.toUpperCase()
  if (m === 'GET' || m === 'HEAD') {
    if (PUBLIC_CATALOGUE_GET.some((re) => re.test(pathname))) {
      return {
        bucket: 'api-public-get',
        limit: envLimit('API_PUBLIC_GET_RATE_LIMIT', 120),
        windowSec: 60,
      }
    }
    return { bucket: 'api-get', limit: envLimit('API_GET_RATE_LIMIT', 300), windowSec: 60 }
  }
  if (m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE') {
    return {
      bucket: 'api-mutation',
      limit: envLimit('API_MUTATION_RATE_LIMIT', 120),
      windowSec: 60,
    }
  }
  return null
}
