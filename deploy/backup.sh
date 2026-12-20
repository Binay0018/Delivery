#!/usr/bin/env bash
# Nightly MongoDB backup for the bundled production Mongo service.
#
# Usage:
#   ./backup.sh
#
# Optional environment:
#   BACKUP_DIR=/opt/bhejodost/backups
#   BACKUP_RETENTION_DAYS=7
#
# Example root cron entry (run daily at 02:15, log to journald):
#   15 2 * * * cd /opt/bhejodost && ./backup.sh >> /var/log/bhejodost-backup.log 2>&1
#
# For managed databases, use the provider's automated backup/PITR instead.
# Also snapshot the VM disk or enable provider volume snapshots for Redis AOF
# and Caddy certificates/data.

set -Eeuo pipefail

die() {
  printf 'backup: ERROR: %s\n' "$*" >&2
  exit 1
}

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir"

[ -f .env.production ] || die ".env.production is missing in $script_dir"
[ -f docker-compose.prod.yml ] || die "docker-compose.prod.yml is missing in $script_dir"

backup_dir="${BACKUP_DIR:-$script_dir/backups}"
retention_days="${BACKUP_RETENTION_DAYS:-7}"
[[ "$retention_days" =~ ^[0-9]+$ ]] || die "BACKUP_RETENTION_DAYS must be an integer"

install -d -m 700 "$backup_dir"

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
target="${backup_dir}/mongodump-${timestamp}.archive.gz"
temporary="${target}.partial"

compose=(docker compose --env-file .env.production -f docker-compose.prod.yml)

# The Mongo service already has MONGO_INITDB_ROOT_* in its container
# environment, so no credentials need to be placed in host command arguments.
if ! "${compose[@]}" exec -T mongo sh -c \
  'mongodump --archive --gzip --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' \
  >"$temporary"; then
  rm -f "$temporary"
  die "mongodump failed"
fi

# Verify the archive is non-empty before promoting it.
[ -s "$temporary" ] || {
  rm -f "$temporary"
  die "backup archive is empty"
}

mv "$temporary" "$target"
chmod 600 "$target"

# Remove local backups older than the retention window.
find "$backup_dir" -maxdepth 1 -type f -name 'mongodump-*.archive.gz' -mtime "+${retention_days}" -delete

printf 'backup: wrote %s (%s bytes)\n' "$target" "$(wc -c <"$target" | tr -d ' ')"
