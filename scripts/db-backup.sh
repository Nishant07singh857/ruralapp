#!/usr/bin/env bash
# Logical backup of the PostgreSQL database in DATABASE_URL.
# Usage: DATABASE_URL=postgresql://... scripts/db-backup.sh [output-dir]
# Writes <output-dir>/ruralapp-<UTC timestamp>.dump (pg_dump custom format,
# restorable with scripts/db-restore.sh / pg_restore). Fail-closed: refuses
# to run without DATABASE_URL. Never prints the connection string.
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  echo "db-backup: DATABASE_URL is not set; refusing to guess a database." >&2
  exit 1
fi
command -v pg_dump >/dev/null 2>&1 || { echo "db-backup: pg_dump not found (install postgresql-client-16)." >&2; exit 1; }

OUT_DIR="${1:-${BACKUP_DIR:-./backups}}"
mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="$OUT_DIR/ruralapp-$STAMP.dump"
TMP_FILE="$OUT_FILE.partial"

# Custom format (-Fc): compressed, supports selective/parallel restore.
# --no-owner/--no-privileges keep the dump portable across environments.
pg_dump --format=custom --no-owner --no-privileges --file="$TMP_FILE" "$DATABASE_URL"
mv "$TMP_FILE" "$OUT_FILE"
(cd "$(dirname "$OUT_FILE")" && sha256sum "$(basename "$OUT_FILE")" > "$(basename "$OUT_FILE").sha256")
echo "db-backup: wrote $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
echo "db-backup: verify restores regularly; a backup that was never restored is a hope, not a backup."
