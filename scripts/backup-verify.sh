#!/usr/bin/env bash
# Verify the newest logical backup produced by scripts/db-backup.sh.
#
# Usage:
#   BACKUP_DIR=./backups bash scripts/backup-verify.sh
#   # optional report to the app (CRON_SECRET-gated intake):
#   BACKUP_VERIFY_REPORT_URL=https://<prod-host>/api/v1/system/backup-verify \
#   CRON_SECRET=... BACKUP_DIR=./backups bash scripts/backup-verify.sh
#   # optional scratch restore drill (DESTRUCTIVE to the scratch DB only):
#   VERIFY_DATABASE_URL=postgres://.../ruralapp_restore_drill \
#   CONFIRM_SCRATCH_RESTORE=yes bash scripts/backup-verify.sh
#
# Checks (exit 1 on any failure):
#   1. a dump exists in BACKUP_DIR (newest ruralapp-*.dump)
#   2. freshness: mtime within BACKUP_MAX_AGE_HOURS (default 26)
#   3. size >= BACKUP_MIN_BYTES (default 10000; truncated-dump floor)
#   4. `pg_restore --list` parses it; table count >= BACKUP_MIN_TABLES (50)
#   5. sha256 sidecar (<dump>.sha256) verified when present; a missing
#      sidecar is a warning (db-backup.sh does not write one yet — see
#      docs/DR_RUNBOOK.md), a mismatching one is a failure
#   6. optional: restore into VERIFY_DATABASE_URL scratch DB + row-count
#      smoke query. Refuses if VERIFY_DATABASE_URL equals DATABASE_URL.
#
# Never prints connection strings or secrets. Verdict logic mirrored in
# src/lib/backup-verify.ts (unit-tested); keep thresholds in sync.
set -uo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
MAX_AGE_HOURS="${BACKUP_MAX_AGE_HOURS:-26}"
MIN_BYTES="${BACKUP_MIN_BYTES:-10000}"
MIN_TABLES="${BACKUP_MIN_TABLES:-50}"

fail=0
note() { echo "backup-verify: $*"; }
bad() { echo "backup-verify: FAIL: $*" >&2; fail=1; }

command -v pg_restore >/dev/null 2>&1 || { echo "backup-verify: pg_restore not found (install postgresql-client-16)." >&2; exit 1; }

# Newest dump by mtime.
DUMP_FILE="$(ls -t "$BACKUP_DIR"/ruralapp-*.dump 2>/dev/null | head -n 1 || true)"
if [ -z "$DUMP_FILE" ] || [ ! -f "$DUMP_FILE" ]; then
  bad "no ruralapp-*.dump found in $BACKUP_DIR — backup schedule broken or wrong BACKUP_DIR"
  # Still report, so the dead-man's switch sees an explicit failure.
  DUMP_FILE=""
fi

SIZE_BYTES=0
COMPLETED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
ARCHIVE_OK=false
TABLE_COUNT=0
CHECKSUM_JSON="null"
SCRATCH_JSON="null"

if [ -n "$DUMP_FILE" ]; then
  BASE="$(basename "$DUMP_FILE")"
  SIZE_BYTES="$(stat -c%s "$DUMP_FILE" 2>/dev/null || stat -f%z "$DUMP_FILE")"
  MTIME_EPOCH="$(stat -c%Y "$DUMP_FILE" 2>/dev/null || stat -f%m "$DUMP_FILE")"
  NOW_EPOCH="$(date -u +%s)"
  AGE_HOURS=$(( (NOW_EPOCH - MTIME_EPOCH) / 3600 ))
  COMPLETED_AT="$(date -u -d "@$MTIME_EPOCH" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -r "$MTIME_EPOCH" +%Y-%m-%dT%H:%M:%SZ)"
  note "newest dump: $BASE (${SIZE_BYTES} bytes, ${AGE_HOURS}h old)"

  if [ "$AGE_HOURS" -gt "$MAX_AGE_HOURS" ]; then
    bad "dump is ${AGE_HOURS}h old (limit ${MAX_AGE_HOURS}h) — backup schedule may be broken"
  fi
  if [ "$SIZE_BYTES" -lt "$MIN_BYTES" ]; then
    bad "dump is only ${SIZE_BYTES} bytes (floor ${MIN_BYTES}) — truncated or empty?"
  fi

  LISTING="$(pg_restore --list "$DUMP_FILE" 2>/dev/null || true)"
  if [ -n "$LISTING" ]; then
    ARCHIVE_OK=true
    TABLE_COUNT="$(printf '%s\n' "$LISTING" | grep -cE '; [0-9]+ [0-9]+ TABLE( DATA)? ' || true)"
    note "archive listing ok, $TABLE_COUNT table entries"
    if [ "$TABLE_COUNT" -lt "$MIN_TABLES" ]; then
      bad "only $TABLE_COUNT table entries (expected >= $MIN_TABLES) — wrong or partial database?"
    fi
  else
    bad "pg_restore --list failed — not a readable pg_dump archive"
  fi

  if [ -f "$DUMP_FILE.sha256" ]; then
    if (cd "$BACKUP_DIR" && sha256sum -c "$(basename "$DUMP_FILE").sha256" >/dev/null 2>&1); then
      CHECKSUM_JSON=true
      note "sha256 sidecar ok"
    else
      CHECKSUM_JSON=false
      bad "sha256 sidecar mismatch — dump corrupted or tampered"
    fi
  else
    note "warning: no .sha256 sidecar (checksum not verified)"
  fi

  # Optional scratch restore drill.
  if [ -n "${VERIFY_DATABASE_URL:-}" ]; then
    if [ -n "${DATABASE_URL:-}" ] && [ "$VERIFY_DATABASE_URL" = "$DATABASE_URL" ]; then
      bad "VERIFY_DATABASE_URL equals DATABASE_URL — refusing to restore over production"
      SCRATCH_JSON=false
    elif [ "${CONFIRM_SCRATCH_RESTORE:-}" != "yes" ]; then
      bad "VERIFY_DATABASE_URL set but CONFIRM_SCRATCH_RESTORE!=yes — drill not run"
      SCRATCH_JSON=false
    else
      note "restoring into scratch database (drill)…"
      if pg_restore --clean --if-exists --no-owner --no-privileges \
           --single-transaction --dbname="$VERIFY_DATABASE_URL" "$DUMP_FILE" 2>/dev/null; then
        SCRATCH_JSON=true
        note "scratch restore ok"
        if command -v psql >/dev/null 2>&1; then
          # Smoke: schema present + a core table is queryable. Counts only.
          psql "$VERIFY_DATABASE_URL" -tAc \
            "SELECT 'tables=' || count(*) FROM information_schema.tables WHERE table_schema='public'" \
            2>/dev/null | sed 's/^/backup-verify: scratch /' || true
        fi
      else
        SCRATCH_JSON=false
        bad "scratch restore FAILED"
      fi
    fi
  fi
else
  BASE="none"
fi

# Optional report to the app intake endpoint (metadata only, no paths).
if [ -n "${BACKUP_VERIFY_REPORT_URL:-}" ]; then
  if [ -z "${CRON_SECRET:-}" ]; then
    bad "BACKUP_VERIFY_REPORT_URL set but CRON_SECRET unset — cannot report (fail closed)"
  else
    PAYLOAD="$(printf '{"file":"%s","sizeBytes":%s,"completedAt":"%s","archiveListOk":%s,"tableCount":%s,"checksumOk":%s,"scratchRestoreOk":%s}' \
      "$BASE" "$SIZE_BYTES" "$COMPLETED_AT" "$ARCHIVE_OK" "$TABLE_COUNT" "$CHECKSUM_JSON" "$SCRATCH_JSON")"
    # Strip null optionals: the API treats absent as "not checked".
    PAYLOAD="$(printf '%s' "$PAYLOAD" | sed 's/,"checksumOk":null//; s/,"scratchRestoreOk":null//')"
    if curl -fsS -m 15 -X POST "$BACKUP_VERIFY_REPORT_URL" \
         -H 'Content-Type: application/json' -H "x-cron-secret: $CRON_SECRET" \
         -d "$PAYLOAD" >/dev/null; then
      note "report posted to backup-verify intake"
    else
      bad "posting report to backup-verify intake failed"
    fi
  fi
fi

if [ "$fail" -ne 0 ]; then
  echo "backup-verify: RESULT FAIL" >&2
  exit 1
fi
note "RESULT OK"
