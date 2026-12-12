# Runbook — Swasth (ruralapp)

Day-to-day operations. Deployment: [DEPLOYMENT.md](DEPLOYMENT.md).
Database detail: [DATABASE.md](DATABASE.md). SLOs: [SLO.md](SLO.md).

## Scheduled jobs (cron)

All endpoints are `POST` with header `x-cron-secret: $CRON_SECRET` and
fail closed when the secret is unset/wrong.

| Endpoint | Cadence | If it stops |
|---|---|---|
| `/api/v1/system/support-escalations` | 15 min | SLA breaches go unnoticed |
| `/api/v1/system/refill-reminders` | hourly | Refill reminders stop |
| `/api/v1/system/subscription-dunning` | daily | Past-due subscriptions not dunned |
| `/api/v1/system/cleanup` | daily | Stale housekeeping data accumulates (audit logs are never deleted) |
| `/api/v1/system/backup-verify` | daily after backup | Backup failures go unreported |
| `/api/v1/admin/licences/expiring` | daily | Expiring licences not flagged |
| Weekly settlements | weekly, manual in admin | Pharmacies not paid — generate last completed Mon–Sun IST cycle, review, approve (RazorpayX) |

Verify a cron manually (never paste the real secret into shell history on
a shared host — use the scheduler's own test run where possible):

```bash
curl -s -X POST https://<domain>/api/v1/system/cleanup -H "x-cron-secret: $CRON_SECRET"
```

## Backups & restore

- Backup: `bun run db:backup` (`scripts/db-backup.sh`); verify daily via
  `scripts/backup-verify.sh` → `/api/v1/system/backup-verify`.
- Restore: `bun run db:restore` (`scripts/db-restore.sh`) — restore into a
  **throwaway** database first, sanity-check row counts/latest orders,
  only then consider production. Managed Postgres PITR is the primary
  recovery path in production (see DATABASE.md).
- Drill quarterly: timed restore + record duration/result. An untested
  backup is not a backup.

## Common incidents

| Symptom | First checks |
|---|---|
| OTPs not arriving | MSG91 keys/template/DLT status; app logs for fail-closed messaging errors. Never enable `ALLOW_DEV_OTP_LOG` in prod. |
| Payments failing / 503 | Razorpay keys, webhook secret + delivery log in Razorpay dashboard, plan ids for subscriptions. |
| Payout approval fails | RazorpayX keys/account + pharmacy fund-account onboarding state (fails closed by design). |
| Realtime updates dead | Realtime service up? `JWT_SECRET` identical in app + realtime? `ALLOWED_ORIGINS` includes public origin? Relay port 3004 must stay internal. |
| Reports/prescriptions won't open | Private bucket config (`STORAGE_PROVIDER`, `S3_*`), signed-URL expiry, legacy public URLs intentionally return 410. |
| AI features disabled | `AI_PROVIDER_DPA_CONFIRMED` only true with signed DPA; per-user quota/cost caps (`AI_DAILY_*`); consent gate returns 403 when patient hasn't allowed AI. |
| Build/CI prisma errors | Engine download needs network (ECONNRESET in sandboxes); see DEPLOYMENT.md §8. |
| Suspected fraud signals | Admin fraud queue — signals are rule-based investigation leads, not proof; verify before acting. |
| Grievance/DPDP request | Admin privacy queue; ack/resolve within DPDP deadlines (docs/DPDP.md); erasure is reviewed/manual, some records retained by law. |

## Safety rails (do not bypass)

- Schedule H/H1 medicines: no dispatch without pharmacist-approved verified
  prescription. Licence-unverified pharmacy/doctor/lab: activity paused.
- Demo login (`NEXT_PUBLIC_ENABLE_DEMO_LOGIN`), dev OTP log, prod seed
  switches: OFF in production, always.
- Secrets only in the secret manager; rotate `JWT_SECRET`/`CRON_SECRET`/
  relay secrets together across app + realtime + cron caller.
- Never `prisma db push` in production; migrations via
  `bun run db:migrate:deploy` only.

## Escalation

Fill in before launch: on-call owner, grievance officer
(`GRIEVANCE_OFFICER_*`), Razorpay/MSG91 support contacts, hosting/DB
provider support, CA for settlement/tax questions. Alerting:
`ALERT_WEBHOOK_URL` + Sentry (`SENTRY_DSN`) — test both monthly.
