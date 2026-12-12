#!/usr/bin/env bash
# Restore a pg_dump custom-format backup into the database in DATABASE_URL.
# Usage: DATABASE_URL=postgresql://... scripts/db-restore.sh <backup.dump>
# DESTRUCTIVE: drops and recreates objects present in the dump
# (pg_restore --clean --if-exists). Fail-closed: requires DATABASE_URL, an
# existing dump file, and explicit confirmation (CONFIRM_RESTORE=yes for
# non-interactive use). Never prints the connection string.
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  echo "db-restore: DATABASE_URL is not set; refusing to guess a database." >&2
  exit 1
fi
DUMP_FILE="${1:-}"
if [ -z "$DUMP_FILE" ] || [ ! -f "$DUMP_FILE" ]; then
  echo "db-restore: usage: DATABASE_URL=... scripts/db-restore.sh <backup.dump>" >&2
  exit 1
fi
command -v pg_restore >/dev/null 2>&1 || { echo "db-restore: pg_restore not found (install postgresql-client-16)." >&2; exit 1; }

if [ "${CONFIRM_RESTORE:-}" != "yes" ]; then
  printf 'db-restore: this will DROP and recreate objects in the target database from %s. Type "restore" to continue: ' "$DUMP_FILE" >&2
  read -r answer
  if [ "$answer" != "restore" ]; then
    echo "db-restore: aborted." >&2
    exit 1
  fi
fi

# Single transaction: a failed restore leaves the target untouched.
pg_restore --clean --if-exists --no-owner --no-privileges \
  --single-transaction --dbname="$DATABASE_URL" "$DUMP_FILE"
echo "db-restore: restored $DUMP_FILE"
echo "db-restore: now run 'bunx prisma migrate deploy' to bring the schema to head, then smoke-test the app."
