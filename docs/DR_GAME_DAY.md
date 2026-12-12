# DR Game Days — drill scripts

Purpose: turn the RPO/RTO **targets** in `docs/DR_RUNBOOK.md` into
measured numbers, and find the broken step before an incident does.
Rules for every drill:

- Never drill against production data or the only backup copy. Scratch
  databases, staging deploys, and copied dumps only.
- One facilitator, one operator, one observer with a stopwatch + notes.
- Announce start/end in the team channel; a drill that pages people
  unannounced is an incident, not a drill (except a planned, approved
  chaos exercise — not yet).
- Record results in the drill log in `docs/DR_RUNBOOK.md`, including
  failures. A failed drill that gets fixed is a success.
- Rollback for every scenario = tear down scratch resources, confirm
  production health endpoint green, confirm no drill artefact (DNS,
  secrets, cron) was left pointing at scratch.

Cadence: scenario 1 monthly (automated where possible), 2 quarterly,
3–5 twice a year once the relevant infrastructure exists.

## Scenario 1 — Backup verification + scratch restore (monthly)

Setup: newest dump copied to the drill host; empty scratch Postgres
(`ruralapp_restore_drill`).

1. `BACKUP_DIR=<dumps> bash scripts/backup-verify.sh` — expect RESULT OK.
2. `VERIFY_DATABASE_URL=<scratch> CONFIRM_SCRATCH_RESTORE=yes
   BACKUP_DIR=<dumps> bash scripts/backup-verify.sh` — scratch restore.
3. Point a staging app at the scratch DB: `prisma migrate deploy`,
   boot, `GET /api/v1/health`, login with a test account, medicine
   search, open one historical order, check wallet ledger sums.
4. Negative tests: truncate a copy of the dump → verify must FAIL;
   rename dumps so newest is >26h old → verify must FAIL; set
   `VERIFY_DATABASE_URL` = `DATABASE_URL` → must refuse.
5. Time steps 2–3: that is the restore portion of RTO.

Pass: all checks behave, smoke tests pass, timings recorded.
Rollback: drop scratch DB.

## Scenario 2 — Bad migration / corrupted data (quarterly)

Setup: staging DB seeded like production; facilitator "corrupts" it
(e.g. drops a column / mass-updates order statuses) at T+0 without
telling the operator what changed.

1. Operator detects via health/SLO signals or user report simulation.
2. Operator stops writes on staging, snapshots the broken DB.
3. Restore last verified dump (or PITR to T−5min if available).
4. `prisma migrate deploy`, smoke suite from scenario 1, plus payment
   reconciliation exercise: list orders in the RPO window and state
   how each would be refunded/re-created.
5. Observer records: detection time, decision time, restore time,
   data-loss window actually achieved vs target.

Pass: service restored within RTO target, data-loss window correctly
identified and communicated. Rollback: rebuild staging from seed.

## Scenario 3 — Host loss (twice a year, once prod exists)

Setup: staging app + DB on separate hosts/VMs.

1. Facilitator kills the app host (stop VM/container, no warning to
   operator beyond the alert).
2. Operator confirms via external monitor (`docs/UPTIME.md`), checks
   DB is intact, redeploys app on a fresh host from the runbook alone
   (no tribal knowledge — every missing step is a runbook bug to fix).
3. Verify: health, OTP login, realtime connect, prescription upload,
   payment webhook test event.
4. Repeat with the DB host if HA standby exists: measure failover.

Pass: RTO within target using only documented steps.
Rollback: restore original hosts, confirm health.

## Scenario 4 — Redis loss (twice a year)

Setup: staging with `REDIS_URL` set, `RATE_LIMIT_REQUIRE_REDIS=1`,
multiple app instances if available.

1. Kill Redis. Expect: cache reads fall back to DB (slower, not down);
   non-auth rate limits fall back to in-memory; **auth/OTP endpoints
   deny** (fail closed) rather than unlimited attempts; realtime
   single-instance still works, multi-instance rooms degrade loudly
   in logs.
2. Restore Redis; confirm counters/cache recover without app restart
   (or document that a restart is required — then fix or accept).
3. Confirm no request hung behind a dead Redis (latency p95 during
   outage recorded).

Pass: behaviour matches `src/lib/rate-limit.ts` policy exactly.
Rollback: Redis back, health green.

## Scenario 5 — Region loss / standby promotion (once Phase 2 exists)

Tabletop first, live second. Walk the promotion checklist in
`docs/DR_RUNBOOK.md` with the actual consoles open: fence primary,
promote replica, flip secrets, DNS switch, reconciliation plan,
user communication draft (Hindi + English). Live version only in a
maintenance window with leadership approval.

Pass: every checklist step has an owner, access, and a time estimate;
gaps become tickets. Rollback: tabletop = none; live = fail back by
the same checklist in reverse, never by re-pointing DNS at a fenced
primary without re-syncing data.

## After every game day

1. Update drill log + RPO/RTO table with measured numbers.
2. File tickets for every undocumented step, missing access, or
   surprising behaviour; link them from the drill log entry.
3. If a target was missed, either fix the cause or honestly widen the
   target — never leave a target nobody believes.
