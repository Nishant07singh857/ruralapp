# Uptime monitoring setup

External monitor (Uptime Kuma / Better Stack / Healthchecks.io / cron +
curl — any is fine) probing production from outside the host, so host or
Caddy failure is detected too. Targets and alert policy: `docs/SLO.md`.

## Checks

| Check | URL | Interval | Expect |
| --- | --- | --- | --- |
| App health (primary) | `https://<prod-host>/api/v1/health` | 60 s | HTTP 200, body contains `"status":"ok"` |
| App root | `https://<prod-host>/` | 5 min | HTTP 200 |
| Realtime (via Caddy) | `https://<prod-host>/realtime/` | 5 min | non-5xx (socket endpoint; auth errors are fine, connection refused/502 is not) |
| TLS expiry | `https://<prod-host>` | daily | > 14 days remaining |

Public health payload (no auth) is status-only by design:

```json
{ "success": true, "data": { "status": "ok" } }
```

Version/commit/uptime and per-dependency checks (database latency,
payments/storage/error-reporting/realtime/redis configured-flags,
rate-limit backend) are returned only with the `x-cron-secret` header
matching `CRON_SECRET` — point the detailed probe at a monitor that can
send custom headers, and never publish that secret in a public status
page. Responses are `Cache-Control: no-store`.

`status: "degraded"` + HTTP 503 means the DB probe failed/timed out
after 2 attempts x 5 s (attempt 1 absorbs Neon compute wake / Render
cold start, attempt 2 confirms) — treat as down for availability
accounting, and give the monitor a >=15 s timeout so a waking DB is
not reported down. Detailed probe (x-cron-secret) also carries DB
size vs `DB_SIZE_LIMIT_MB`, notification channel configuration, and
retry-queue (NotificationOutbox) depth by status.

## Notification retry cron

Failed SMS/WhatsApp/email/push sends queue in `NotificationOutbox`
with exponential backoff. Drain them every 1-5 min from the same
external scheduler:

```cron
*/2 * * * * curl -fsS -m 30 -X POST -H "x-cron-secret: $CRON_SECRET" https://<prod-host>/api/v1/system/notification-outbox
```

Rows that exhaust 5 attempts land in `DEAD` (visible in the detailed
health probe) — alert on DEAD > 0. Marketing rows re-check DPDP
consent + opt-out before replay; OTP/reset sends are never queued.

## Alert hook

Point the monitor's webhook at the on-call channel. Env name reserved
for it: `ALERT_WEBHOOK_URL` (set in the monitor + secret manager, never
committed). Example payload most monitors can template:

```json
{
  "text": "[ruralapp] {{monitor}} is {{status}} ({{duration}}) — {{url}}",
  "monitor": "{{monitor}}",
  "status": "{{status}}",
  "checked_at": "{{timestamp}}"
}
```

Escalate after 3 consecutive failed health checks (≈3 min); auto-resolve
on recovery and record the downtime against the error budget in
`docs/SLO.md`.

## Self-hosted fallback (no vendor)

A cron on a *different* host than production:

```cron
* * * * * curl -fsS -m 10 https://<prod-host>/api/v1/health | grep -q '"status":"ok"' || curl -fsS -m 10 -X POST -H 'Content-Type: application/json' -d '{"text":"[ruralapp] health check FAILED"}' "$ALERT_WEBHOOK_URL"
```

Add failure-count state (only alert on the 3rd consecutive failure) in
the wrapper script to avoid paging on a single blip.
