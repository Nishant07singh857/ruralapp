# Service Level Objectives (SLOs)

Owner: platform. Review monthly; tighten only with a month of data.
These are targets for the production deployment (Next.js app with
in-process SSE realtime + Postgres behind Caddy), measured externally where possible
so a dead app cannot report itself healthy. See `docs/UPTIME.md` for the
monitor setup and `GET /api/v1/health` for the probe contract.

## SLIs and targets

| SLI | Definition | Target (30-day window) |
| --- | --- | --- |
| Availability | `GET /api/v1/health` returns 200 (includes DB check) from an external monitor, 1-min interval | **99.5%** (≈3.6 h/month error budget) |
| API latency | p95 of `/api/v1/*` request latency (observability logs: `latencyMs` per route) | **p95 < 800 ms**, p99 < 2 s |
| API errors | 5xx responses / total API responses (excluding 4xx client errors) | **< 0.5%** |
| Order path success | `order_created` → `payment_paid` domain events; payment verify/webhook failures alert separately | no silent loss: every paid order reconciled |
| Realtime | socket connect success for authenticated users; relay failures logged | best-effort (polling/refresh fallback), 99% connect |
| Uploads | prescription upload success when storage is configured | **99%**, failures are honest 502/503, never silent |

## Error budget policy

- Budget = 100% − target over a rolling 30 days (availability: ~216 min).
- **>50% budget burned in 7 days:** freeze non-essential releases, spend
  the week on reliability (top error from Sentry + slowest routes).
- **Budget exhausted:** only reliability/security fixes ship until the
  window recovers. Feature work resumes when burn rate < 1× for 7 days.
- Every budget-burning incident gets a blameless note: timeline, cause,
  detection gap, one concrete prevention. Link it from this file's PR.

## Alerting

Alerts fire to the on-call webhook (`ALERT_WEBHOOK_URL`, configured in
the monitor/secret manager — never committed) and, once a Sentry DSN is
set (`SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN`), new-issue alerts from
Sentry. Page-worthy (wake someone):

1. Health endpoint non-200 for **3 consecutive minutes**.
2. 5xx rate > 2% over 10 minutes, or any payment webhook signature
   failure spike (possible attack or gateway misconfig).
3. DB check `timeout`/`error` in health payload, or disk > 85%.

Ticket-worthy (next working day): p95 latency breach for 1 h, error
budget burn > 2×, bundle-budget CI failures, Sentry issue volume doubling
week-over-week, storage backend falling back/unconfigured in production.

## Measurement notes

- Latency/errors: structured JSON logs from `src/lib/with-observability.ts`
  (`route`, `status`, `latencyMs`, `requestId`) — aggregate in whatever
  log sink the host provides; no PHI is logged (ids + route names only).
- Funnel/product health: `DomainEvent` counts via admin analytics
  (`src/lib/analytics.ts`); a sudden drop in `request_created` or
  `payment_paid` vs the 7-day median is an incident signal, not just a
  business metric.
- Health depth is intentionally shallow-but-real: DB probe with 2 s
  timeout, version/commit, uptime, and configured/not-configured flags
  for payments/storage/error-reporting/realtime/redis. It never exposes
  hosts, URLs, or secrets.
