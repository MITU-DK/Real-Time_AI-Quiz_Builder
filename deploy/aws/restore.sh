#!/usr/bin/env bash
# Puts a backup in place of the current database:  sudo bash deploy/aws/restore.sh /var/backups/quizarena/quiz-....dump
# The backup is loaded beside the live database first, so a broken file changes nothing. The replaced database is kept.
set -euo pipefail

file="$(realpath "${1:?give the .dump file to restore}")"
cd "$(dirname "$0")/../.."
[[ -s "$file" ]] || { echo "$file is missing or empty." >&2; exit 1; }
read -rp "Replace the live database with $(basename "$file")? Type yes: " answer
[[ "$answer" == yes ]] || { echo "Nothing was changed."; exit 1; }

kept="quiz_before_$(date -u +%Y%m%d_%H%M%S)"
in_postgres() { docker compose exec -T postgres "$@"; }

in_postgres dropdb -U quiz --if-exists quiz_incoming
in_postgres createdb -U quiz quiz_incoming
in_postgres pg_restore -U quiz -d quiz_incoming --exit-on-error < "$file"

docker compose stop backend
in_postgres psql -U quiz -d postgres -q -v ON_ERROR_STOP=1 --single-transaction \
  -c "ALTER DATABASE quiz RENAME TO $kept" -c "ALTER DATABASE quiz_incoming RENAME TO quiz"
docker compose up -d --wait # also brings an older backup to the current schema
echo "Restored. The replaced database is kept as $kept. To delete it: docker compose exec postgres dropdb -U quiz $kept"
