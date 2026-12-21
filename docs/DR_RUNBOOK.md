# Disaster Recovery Runbook — ruralapp / Swasth

Owner: platform. Review quarterly and after every incident/drill.
Companions: `docs/DATABASE.md` (backup/restore mechanics), `docs/SLO.md`,
`docs/UPTIME.md`, `docs/DR_GAME_DAY.md` (drill scripts).

## Honest current state (2026-12-12)

What exists in code today:

- Logical backups: `scripts/db-backup.sh` (pg_dump custom format,
  fail-closed without `DATABASE_URL`, never prints the connection string).
- Restore: `scripts/db-restore.sh` (destructive, typed confirmation,
  single transaction).
- Backup verification: `scripts/backup-verify.sh` +
  `POST /api/v1/system/backup-verify` (CRON_SECRET-gated intake, pure
  verdict logic in `src/lib/backup-verify.ts`, unit-tested). It checks
  existence, freshness (≤26h), size floor, `pg_restore --list` parse,
  table count, optional sha256 sidecar, optional scratch restore.
- Health probe `GET /api/v1/health` (DB check, configured-flags only).

What does **NOT** exist yet — do not claim otherwise to users, partners,
or auditors:

- No production deployment has been drilled end-to-end (no live restore
  of a production backup has been performed or timed). A local scratch
  restore drill DID pass 2026-12-21 — see Drill log; that proves the
  scripts + schema, not production RTO.
- No WAL archiving / PITR is configured in this repo; that is a
  managed-Postgres provider setting, not code.
- No multi-region deployment, read replica, or automated failover.
- No off-site/off-account backup copy automation in-repo.
- (`db-backup.sh` now writes the `.sha256` sidecar — verified in the
  2026-12-21 drill, `sha256sum -c` OK.)

## RPO / RTO targets (targets, not measured results)

| Scenario | RPO target | RTO target | Basis |
| --- | --- | --- | --- |
| Accidental data corruption / bad migration, PITR available | ≤ 5 min | ≤ 2 h | Provider WAL archiving (must be enabled + drilled) |
| Same, logical backups only | ≤ 24 h (last daily dump) | ≤ 4 h | Daily `db-backup.sh` + `db-restore.sh` |
| Host/VM loss, same region | ≤ 24 h (or PITR ≤5 min) | ≤ 4 h | Redeploy app + restore/reattach DB |
| Region loss (standby strategy below, once built) | ≤ 1 h | ≤ 8 h | Warm standby promotion, manual |
| Region loss (today, no standby) | ≤ 24 h if dumps copied off-region | 1–2 days | Rebuild from scratch in a new region |

These are planning targets to validate in game days
(`docs/DR_GAME_DAY.md`). Until a drill measures them, report them as
targets only. Tighten only with drill evidence.

Data-loss honesty by data class: orders/payments/wallet ledger are the
money record — prefer PITR and reconcile payments against the gateway
after any restore (gateway is the external source of truth for money
movement; `docs/SLO.md` "no silent loss"). Prescription uploads live in
object storage, not the DB dump — a DB restore does not restore files;
storage versioning/replication must be configured separately and
drilled. Redis holds only cache + rate-limit counters: losing it is
acceptable (cache cold-starts; rate limits reset — see Redis section).

## Backup schedule + verification (minimum bar)

1. Daily `db-backup.sh` from cron/systemd-timer on the DB host (or
   provider automated backups **plus** this logical dump — logical dumps
   are the portable floor). Immediately before every production
   `prisma migrate deploy`, take an extra dump.
2. Copy each dump off-host and off-region (object storage with
   versioning + lifecycle ≥ 30 days), encrypted at rest. A backup on
   the same disk as the database is not a backup.
3. Daily, after the dump: `scripts/backup-verify.sh` with
   `BACKUP_VERIFY_REPORT_URL` + `CRON_SECRET` set, so the verdict lands
   in app logs (`event:"backup-verify"`) and failures fire
   `ALERT_WEBHOOK_URL`. Alert also on **absence**: no ok verdict in 26h
   = dead-man's switch (external monitor / log alert).
4. Monthly: scratch restore drill
   (`VERIFY_DATABASE_URL=... CONFIRM_SCRATCH_RESTORE=yes
   scripts/backup-verify.sh`) into a throwaway database, then
   `prisma migrate deploy` + app smoke tests against it. Record date,
   dump used, duration, result in the drill log below.
5. TODO (integrator): make `db-backup.sh` write `<dump>.sha256` so
   verification covers integrity, and add backup age to the health/
   uptime dashboard.

## Restore procedure (production)

Preconditions: incident declared, writes stopped (maintenance mode /
Caddy 503 page / app scaled to 0 — a restore under live writes corrupts
both), target database identified, dump chosen (newest verified;
prefer PITR timestamp just before the corrupting event).

1. Snapshot the current (broken) database first if it is reachable —
   forensics and possible partial recovery.
2. `DATABASE_URL=<target> CONFIRM_RESTORE=yes bash scripts/db-restore.sh <dump>`
   (or provider PITR restore to a new instance; never restore over the
   only copy).
3. `bunx prisma migrate deploy` to bring schema to head.
4. Smoke: `/api/v1/health` ok; login OTP flow; medicine search; one
   test order end-to-end in a test pharmacy; wallet balance spot-check
   against ledger; payment reconciliation vs gateway for the
   RPO window (orders paid but missing after restore must be refunded
   or re-created — never silently dropped).
5. Re-enable writes, watch 5xx/latency against `docs/SLO.md`, announce
   recovery + actual RPO/RTO achieved.
6. Blameless note within 48h: timeline, data lost (exact window),
   detection gap, one prevention. Link from `docs/SLO.md`.

Rollback of a bad deploy (not data loss): redeploy previous build;
migrations are forward-only — compensating migration or pre-deploy
backup restore (step above). Never edit an applied migration.

## Multi-region strategy (design, not built)

Phase 1 — single region, done right (prerequisite for everything else):
managed HA Postgres (synchronous standby in-region), PITR on, dumps
copied off-region, app stateless behind Caddy, Redis managed or
single-node with persistence off (cache/counters only), object storage
versioned. This covers host/AZ loss, which is the realistic failure.

Phase 2 — warm standby region (when revenue/users justify the cost):
- Primary region serves all writes. Standby region: app deployed but
  scaled to minimum, Postgres async read replica (provider cross-region
  replication), dumps + WAL shipped to standby object storage.
- DNS (low TTL, health-checked) is the failover lever; promotion is
  **manual** (human confirms primary is truly down — split-brain with
  two primaries corrupts the money ledger; manual promotion with a
  checklist beats automatic promotion done wrong).
- Promotion checklist: fence primary (revoke DB credentials / stop
  app), promote replica, run `prisma migrate deploy`, flip
  `DATABASE_URL` secret, scale app up, DNS switch, payment
  reconciliation for the replication-lag window, announce.
- Expected: RPO = replication lag (target ≤1h, usually seconds),
  RTO ≤8h including human decision time. Drill twice a year.
- Data residency: both regions in India (DPDP; health data) unless a
  documented legal review says otherwise.

Phase 3 — active-active is explicitly **not** planned: multi-writer
Postgres + money ledger + Schedule-H gating make conflict resolution a
correctness risk that dwarfs the availability gain at this scale.

## Read-replica + cache strategy

- Read replica (in-region first): route only stale-tolerant reads —
  medicine catalog search, public pharmacy/doctor listings, analytics.
  Never route: auth, wallet, order state, stock checks before order
  placement, licence/gate decisions. Replication lag must be monitored
  and the app must fall back to primary on replica error. (No replica
  routing exists in code yet — this is the design to implement; Prisma
  read-replica extension or a second client is an integrator decision.)
- Cache (Redis, `src/lib/redis.ts`): cache-aside via `getOrSetCache`
  with TTL + explicit invalidation on write (existing pattern:
  pharmacy dashboard). Fail-open: Redis down = DB reads, never errors.
  Cache only non-PHI or carefully-scoped data; keys must not embed
  patient identifiers. In multi-region, cache is per-region (no
  cross-region invalidation) — TTL bounds staleness.
- Rate limiting (`src/lib/rate-limit.ts`): Redis fixed-window counters
  shared across instances; auth/OTP endpoints fail closed when Redis
  is configured-but-down; `RATE_LIMIT_REQUIRE_REDIS=1` in any
  multi-instance deployment. Realtime fan-out (in-process SSE today)
  needs Redis pub/sub behind `src/lib/realtime-bus.ts` before scaling
  past one instance.

## Drill log

| Date | Drill | Dump/Scenario | Result | Measured RTO | Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-12-21 | Scenario 1 scratch restore (local throwaway PG 18.4, audit item 18) | `scripts/db-backup.sh` dump 404K, sha256 verified, `scripts/db-restore.sh` into second DB | PASS — 106/106 tables, 10,021/10,021 rows, 0 per-table diffs, User md5 hash identical src/dst | restore 9.4s (drill-size data) | Schema = all 13 repo migrations applied; rows = A/B test seed + 10,000 synthetic AuditLog rows. NOT production data/volume — prod-size RTO still unmeasured. A/B ownership checks (11/11) ran against the source DB app server the same day: `scripts/ab-ownership-check.mjs`. |
