#!/usr/bin/env bash
# Plays one full game through nginx and kills a backend while the first question is open.
# Usage: deploy/scale/chaos.sh [backend1|backend2] [players]
# Needs the stack from docker-compose.yml to be running. Registers a throwaway host account on it.
# ENV_FILE (default deploy/scale/.env) is the same file the stack was started with.
set -euo pipefail

victim="${1:-backend2}"
players="${2:-40}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
env_file="${ENV_FILE:-$root/deploy/scale/.env}"
compose="docker compose -f $root/deploy/scale/docker-compose.yml --env-file $env_file"

export TARGET_URL="${TARGET_URL:-http://localhost:8080}"
eval "$(node "$root/load-tests/seed.js")"
SCENARIO=game MAX_USERS="$players" CHAOS_CMD="$compose kill $victim" node "$root/load-tests/load-test.js"
$compose up -d "$victim" >/dev/null   # bring it back so the next run starts from a full stack
