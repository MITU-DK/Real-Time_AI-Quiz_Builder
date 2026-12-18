#!/usr/bin/env bash
# Runs the end-to-end test on a laptop: starts a throwaway PostgreSQL and Redis in Docker, applies the migrations,
# runs Playwright (which starts the backend and frontend) with the Chrome already installed, then cleans up.
set -euo pipefail
cd "$(dirname "$0")"

docker rm -f e2e-pg e2e-redis >/dev/null 2>&1 || true
docker run -d --rm --name e2e-pg -e POSTGRES_USER=quiz -e POSTGRES_PASSWORD=e2e-only -e POSTGRES_DB=quiz -p 127.0.0.1:55433:5432 postgres:16-alpine >/dev/null
docker run -d --rm --name e2e-redis -p 127.0.0.1:56380:6379 redis:7-alpine >/dev/null
trap 'docker rm -f e2e-pg e2e-redis >/dev/null 2>&1 || true' EXIT

export POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55433 POSTGRES_USER=quiz POSTGRES_PASSWORD=e2e-only POSTGRES_DB=quiz
export REDIS_HOST=127.0.0.1 REDIS_PORT=56380 JWT_SECRET=e2e-only-secret-e2e-only-secret-000
export E2E_USE_SYSTEM_CHROME="${E2E_USE_SYSTEM_CHROME:-1}"

until docker exec e2e-pg pg_isready -U quiz >/dev/null 2>&1; do sleep 1; done
(cd ../backend && npm run build >/dev/null && node dist/db/migrate.js)
npx playwright test "$@"
