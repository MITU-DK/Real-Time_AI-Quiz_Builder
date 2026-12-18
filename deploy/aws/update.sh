#!/usr/bin/env bash
# Brings the server to the newest version of its branch: backup, pull, build, migrate, restart.
# A running game pauses for a few seconds and goes on, because its state is in PostgreSQL and Redis.
set -euo pipefail

main() { # a function, so that bash has read all of it before `git pull` changes this file
  cd "$(dirname "$0")/../.."
  local before
  before="$(git rev-parse --short HEAD)"
  bash deploy/aws/backup.sh
  git pull --ff-only
  if ! bash deploy/aws/start.sh; then
    echo "The update failed. To go back: git reset --hard $before && bash deploy/aws/start.sh" >&2
    echo "If the database has to go back too: bash deploy/aws/restore.sh <the backup made just now>" >&2
    exit 1
  fi
  echo "Updated from $before to $(git rev-parse --short HEAD)."
}
main
exit
