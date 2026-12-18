#!/usr/bin/env bash
# Builds the images, starts everything and waits until the site answers. A failed build leaves the running version alone.
set -euo pipefail
cd "$(dirname "$0")/../.."

docker compose build
docker compose up -d --wait --remove-orphans

site="$(sed -n 's/^PUBLIC_URL=//p' .env)"
for _ in $(seq 60); do # the first certificate takes a few seconds
  if curl -fsS --max-time 5 "$site/ready" 2>/dev/null; then
    echo
    docker image prune -f >/dev/null
    docker builder prune -f --filter until=168h >/dev/null
    exit 0
  fi
  sleep 3
done
echo "The containers run, but $site/ready does not answer. Look at: docker compose logs --tail 50 caddy backend" >&2
exit 1
