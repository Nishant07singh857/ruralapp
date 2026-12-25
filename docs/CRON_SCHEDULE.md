# Cron schedule — system tick endpoints

The schedulable cron endpoints (7 at audit time, plus the notification-outbox added with item 60), who calls them, and how to verify they
actually run (AI KAIN audit item 62). Before this, the endpoints existed
and failed closed, but nothing called them.

## How it works

One caller, `scripts/cron-tick.mjs`, is run **every 15 minutes** by a
scheduler. It decides which jobs are due (UTC) and POSTs each one
sequentially with header `x-cron-secret: $CRON_SECRET`. Every endpoint
fails closed: no `CRON_SECRET` on the web service → 503; wrong/missing
header → 401. The caller also fails closed: without `CRON_SECRET` +
`APP_BASE_URL` (https) it exits non-zero and calls nothing. All jobs are
idempotent ticks — a repeated run is safe, a missed tick is caught up by
the next one (daily jobs run at the first tick of their UTC hour).

## Schedule

| Job | Endpoint | Cadence | Time (UTC → IST) | Purpose |
|---|---|---|---|---|
| support-escalations | `POST /api/v1/system/support-escalations` | every 15 min | — | Support SLA breach sweep (URGENT first-response SLA is 1h) |
| storage-purge | `POST /api/v1/system/storage-purge` | every 15 min | — | DPDP storage purge outbox drain (retry/backoff) |
| payout-sync | `POST /api/v1/system/payout-sync` | every 15 min | — | RazorpayX payout reconciliation |
| notification-outbox | `POST /api/v1/system/notification-outbox` | every 15 min | — | Notification retry outbox (SMS/WhatsApp/email/push, backoff). Endpoint ideal is 1–5 min; the 15-min tick bounds retry latency to ≤15 min — run the scheduler every 5 min if faster retries matter (all jobs are idempotent) |
| refill-reminders | `POST /api/v1/system/refill-reminders` | hourly | `:00` tick | Refill schedule sync + reminders + broadcast expiry |
| licences-expiring | `POST /api/v1/admin/licences/expiring` | daily | 03:00 UTC → 08:30 IST | Licence expiry warnings (≤1/entity/day) + reservation sweep |
| subscription-dunning | `POST /api/v1/system/subscription-dunning` | daily | 03:00 UTC → 08:30 IST | Subscription lifecycle transitions + dunning |
| cleanup | `POST /api/v1/system/cleanup` | daily | 19:00 UTC → 00:30 IST | Housekeeping (prunes old notifications; audit logs never deleted) |
| settlement-generation | `POST /api/v1/system/settlement-generation` | weekly | Mon 04:00 UTC → 09:30 IST | DRAFT settlements for the completed Mon–Sun IST cycle, every APPROVED pharmacy (idempotent; approval/payout stay admin+MFA) |

Not a tick: `POST /api/v1/system/backup-verify` is a **report intake** —
the host holding the dumps runs `scripts/backup-verify.sh` daily after
`db-backup.sh` and posts its findings there (same `x-cron-secret`). Do
not schedule empty calls to it. See `docs/DR_RUNBOOK.md`.

Weekly settlement generation runs from the `settlement-generation`
tick above (DRAFT only); the admin generate action remains available
for catch-up/manual cycles.

## Turn it on (pick ONE scheduler)

Prerequisite either way: set `CRON_SECRET` (long random value) on the
**web service** first, or every call returns 503.

### Option A — Render cron service (blueprint)

`render.yaml` contains a commented-out `swasth-cron` service block.
Uncomment it, sync the blueprint, and set its `CRON_SECRET` (same value
as the web service) and `APP_BASE_URL` (the web service's public URL).
Note: Render cron services are a paid service type — check current
Render pricing before enabling; that is why the block ships commented.

### Option B — GitHub Actions workflow (free, shipped)

`.github/workflows/cron-tick.yml` runs the caller every 15 minutes.
Owner setup: add repo Actions secrets `CRON_SECRET` (same value as the
web service) and `APP_BASE_URL` (web service public https URL). Until
both exist the job exits green with a notice and calls nothing. Note:
GitHub schedules only run from the repository's **default branch**, so
this workflow starts ticking once it is merged there. Pick ONE
scheduler (this OR Render cron OR crontab), never two.

### Option C — external scheduler / host crontab (free)

Any scheduler that can run a command or POST with a header:

```cron
*/15 * * * *  cd <repo> && CRON_SECRET=… APP_BASE_URL=https://<host> node scripts/cron-tick.mjs
```

Or POST each endpoint directly from a hosted cron service
(cron-job.org, GitHub Actions schedule, UptimeRobot-style pinger with
custom headers) at the cadences in the table, always with header
`x-cron-secret: <secret>` and body `{}`.

## Verify it is really running

```bash
# What would run right now (calls nothing):
node scripts/cron-tick.mjs --dry-run

# Force one job now (needs CRON_SECRET + APP_BASE_URL in env):
node scripts/cron-tick.mjs --job cleanup

# Direct call (never paste the real secret into shared shell history):
curl -s -X POST https://<host>/api/v1/system/cleanup \
  -H "x-cron-secret: $CRON_SECRET" -H 'content-type: application/json' -d '{}'
```

Expected: HTTP 200 with `{ success:true, data:{…} }`. 401 = secret
mismatch; 503 = `CRON_SECRET` unset on the web service. The caller logs
one JSON line per job (`event:"cron-tick"`, status, ms) and exits 1 if
any job failed — point the scheduler's failure alert at that exit code.
A silent scheduler is the failure mode this doc exists to prevent:
check the `cron-tick` log lines (or the jobs' visible effects — SLA
escalations, refill reminders, purge queue depth) after enabling.
