# Deploying Quizmat

Two ways to run it: everything in Docker on one machine (below), or the pieces on your own hosts. For a public server with HTTPS, follow [DEPLOY-AWS.md](./DEPLOY-AWS.md). Either way you need PostgreSQL 16, Redis 7 and the Node 24 backend; the frontend is static files.

## 1. One machine with Docker Compose

```bash
cp .env.example .env        # replace every value; .env is git-ignored
docker compose up -d --build --wait
```

Open `http://localhost:8080`. Compose starts PostgreSQL, Redis, a one-shot `migrate` job (the backend only starts after it succeeds), the backend and an nginx that serves the frontend and forwards `/api` and the WebSocket to the backend. All ports are bound to `127.0.0.1`. To publish it, use `deploy/aws/`, which adds Caddy with automatic HTTPS. With your own proxy, send `/api` and `/socket.io` to the backend directly: it trusts exactly one proxy, and behind two of them all visitors would share one rate limit. Data lives in the `postgres-data` and `redis-data` volumes. `docker compose down` keeps them, `docker compose down -v` deletes them.

Two backends behind a load balancer, with a kill-one-instance test, are in `deploy/scale/` (see "Scaling" in the README).

## 2. Environment variables

**Backend** (`backend/.env`, see `backend/.env.example`)

| Variable | Required | Meaning |
|---|---|---|
| `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | yes | PostgreSQL connection |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | yes | Redis connection. Redis carries live game state, Socket.IO broadcasts, rate-limit counters and the generation queue |
| `JWT_SECRET` | yes | Signs host tokens. At least 32 characters when `NODE_ENV=production` |
| `FRONTEND_ORIGIN` | yes in production | Comma-separated browser origins allowed to call the API and open sockets |
| `NODE_ENV` | | `production` in deployments |
| `PORT` | | Default `3001` |
| `GROQ_API_KEY` | for AI generation | Without it, generation jobs fail with a generic message; everything else works |
| `AI_DAILY_SITE_LIMIT` | | AI requests the whole site may make per UTC day, default `200`. Set it to what your provider plan allows. Each teacher also has their own daily allowance (20 quizzes, 40 rewrites, 20 summaries) |
| `INSTANCE_ID` | | Stable name of this process (logs, `/health`, scheduler leases). Default is hostname plus process id |
| `SCHEDULER_LEASE_MS` | | Scheduler lease length, default `5000`; it must exceed your slowest game transition |
| `API_RATE_LIMIT` | | API requests per address per 15 minutes, default `300` (sign-in, generation and polling have their own limits) |
| `RATE_LIMIT_STORE` | | `redis` (default, shared by all instances) or `memory` (single process or tests) |
| `RUN_WORKER` | | `true` (default) runs the generation worker inside the API; `false` when you run `npm run worker` separately |
| `GENERATION_TIMEOUT_MS` | | Time limit for one AI attempt, default `45000`; a job has 3 attempts with exponential backoff |
| `METRICS_TOKEN` | | Enables `/metrics` and `/metrics/prometheus`, readable only with this bearer token |
| `LOG_LEVEL` | | `debug`, `info` (default), `warn`, `error` |

**Frontend** (build-time, baked into the bundle): `VITE_API_URL` (for example `https://quiz.example.com/api`) and `VITE_SOCKET_URL` (the backend origin, for example `https://quiz.example.com`). In the Docker image they are build arguments.

## 3. Database migrations

Run once per release, before the new backend starts: `npm run db:migrate` (or `node dist/db/migrate.js` in the image). Migrations are numbered SQL files applied in order and recorded, so running it twice is safe. Compose does this in the `migrate` service. With several backend instances, run it once, not per instance.

## 4. Health, readiness and monitoring

- `GET /health`: the process is alive. Restart the container if this fails.
- `GET /ready`: `200` only when PostgreSQL and Redis both answer within two seconds, else `503`. Send traffic only to instances that are ready.
- `GET /metrics` (JSON) and `GET /metrics/prometheus` (Prometheus text): enabled by `METRICS_TOKEN`. Example scrape config: `authorization: { credentials: <token> }` on the job. The frontend container does not forward `/metrics*`; scrape the backend directly on the internal network (for example `backend:3001`). Watch `scheduler.stalled_sessions`, `scheduler.transition_failures`, `scheduler.lateness_ms` and `generation.failed`.
- Logs are one JSON object per line and never contain nicknames, PINs, resume tokens or answers.
- API reference: `GET /api/docs` (Swagger UI) and `/api/docs/openapi.json`.

## 5. Scaling notes

- **More API capacity:** run more backend containers with distinct `INSTANCE_ID`s behind any load balancer that passes WebSocket upgrades. Sticky sessions are not needed. Details and measured results: README, "Scaling".
- **Generation capacity:** set `RUN_WORKER=false` on the API containers and run `npm run worker` (or `node dist/worker.js`) in separate containers; add workers freely, each host still has at most one running job.
- **Single points of failure:** one PostgreSQL and one Redis. For production use managed or replicated versions of both. If Redis is lost, running games are lost.
- **Shutdown:** containers receive `SIGTERM`; the backend finishes its current transition and exits within ten seconds. Give your orchestrator at least that long.

## 6. Pre-launch checklist

- [ ] Every secret replaced (`POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `JWT_SECRET`) and none committed.
- [ ] `FRONTEND_ORIGIN` equals the exact URL players use, including `https://`.
- [ ] TLS in front of everything (the Compose file publishes plain HTTP on loopback only).
- [ ] `/ready` is what your load balancer checks.
- [ ] Backups for PostgreSQL.
- [ ] A signed-in host can generate a quiz (needs `GROQ_API_KEY`), host a game, and a phone can join at `/play`.
