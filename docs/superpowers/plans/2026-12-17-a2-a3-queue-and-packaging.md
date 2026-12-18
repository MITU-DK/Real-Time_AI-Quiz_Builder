# A2 + A3: Generation Job Queue, Packaging, API Docs, Metrics — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline) or superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** AI quiz generation runs as a retried, time-limited background job; the whole stack runs from one `docker compose up`; every REST route is documented and kept in sync by a test; metrics are available in Prometheus format.

**Architecture:** BullMQ queue `quiz-generation` on the existing Redis. The API enqueues and returns `202 {jobId}`; a worker (in-process by default, or `npm run worker`) calls the existing `generateQuiz`. Job ownership and the one-job-per-host rule are enforced with job data and a Redis key. OpenAPI lives in `backend/openapi.yaml`, is served from `/api/docs`, and a test compares it to Express's real routes.

**Tech Stack:** Node 24, TypeScript, Express 4, BullMQ 6.7.15, ioredis 5, `swagger-ui-dist`, `yaml`, React 19 + Vite, nginx, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (sections A2, A3).

## Global Constraints

- One batch at a time; the owner commits at the end. Existing 39 backend tests and 11 frontend tests keep passing.
- Schema changes only via a new migration (none are needed here).
- Logs never contain topics' owners' personal data, tokens or raw provider errors in API responses; job errors shown to users are generic.
- Queue: 3 attempts, exponential backoff starting at 1000 ms, per-attempt timeout `GENERATION_TIMEOUT_MS` (default 45000), results kept 1 hour (`age: 3600`), at most one queued or running job per host.
- Job states exposed: `queued | running | done | failed`; jobs are owner-scoped, another host's job is `404`.
- Prometheus output is added beside the existing JSON `/metrics`, with the same `METRICS_TOKEN` guard.
- Docker: multi-stage builds, non-root runtime, all published ports bound to `127.0.0.1`, secrets only from an env file that is git-ignored.
- Pin new dependencies exactly.

## Review Focus

1. A provider call hangs: the attempt times out, retries, then fails with a generic message (Task 1 test).
2. A host double-clicks Generate: the second request returns `409` with the existing job id, not a second job (Task 1).
3. The worker is stopped when jobs arrive: they stay queued and run after it starts (Task 1).
4. A route is added without a spec entry, or the spec lists a route that does not exist: the coverage test fails (Task 4).
5. The compose stack starts before the schema is ready: migrate job gates the backend (Task 5, verified live).

---

### Task 1: Generation queue, worker, jobs API

**Files:**
- Create: `backend/src/config/generationQueue.ts`, `backend/src/services/generationWorker.ts`, `backend/src/controllers/quiz/getJob.ts`, `backend/src/routes/jobRoutes.ts`, `backend/src/worker.ts`, `backend/tests/generation-queue.test.cjs`
- Modify: `backend/src/controllers/quiz/generateQuiz.ts`, `backend/src/app.ts`, `backend/src/server.ts`, `backend/package.json` (dep `bullmq@6.7.15`, script `worker`), `backend/.env.example`

**Interfaces:**
- Produces:
  - `GenerationJobData = { hostId: number; topic: string; difficulty: string; numQuestions: number }`
  - `enqueueGeneration(data): Promise<{ jobId: string } | { busy: true; jobId: string }>` — sets Redis key `gen:active:<hostId>` (NX, TTL 5 min) to the new job id; if the key exists returns `{ busy, jobId }`.
  - `getJobForHost(jobId, hostId): Promise<JobView | null>`; `JobView = { id: string; status: 'queued'|'running'|'done'|'failed'; draft?: unknown; error?: string }`; `null` for a missing job or another host's job.
  - `startGenerationWorker(generate = generateQuiz, options?: { timeoutMs?: number; backoffMs?: number }): Worker` and `closeGeneration(): Promise<void>`.
  - `POST /api/quizzes/generate` → `202 {jobId}` or `409 {error, jobId}`; `GET /api/jobs/:id` (auth) → `200 JobView` or `404`.

- [ ] **Step 1: Write failing tests** `generation-queue.test.cjs` (skip without `QUIZ_TEST_REDIS_PORT`; unique queue prefix per test file so runs do not collide): success returns `done` with the draft; a generator that throws once then succeeds ends `done` after a retry (backoffMs 50); a generator that always throws ends `failed` with a generic error and never leaks its message; a generator that never resolves is cut by `timeoutMs: 100` and fails after 3 attempts; another host's job returns `null`; a second enqueue for the same host while one is active returns `busy` with the first id, and after completion a new enqueue works; jobs enqueued before the worker starts run after it starts; `done` job keeps result (`removeOnComplete.age` is 3600 on the stored job opts). Plus HTTP-level: `POST /generate` invalid body → 400; valid → 202; `GET /api/jobs/:id` with another user's token → 404.
- [ ] **Step 2: Run; expected FAIL** (modules missing).
- [ ] **Step 3: Implement** the interfaces. BullMQ gets its own connection options from the same `REDIS_*` env with `maxRetriesPerRequest: null`. Release `gen:active:<hostId>` on `completed` and on `failed` after the final attempt (worker events) and by TTL. The processor wraps `generate` in `Promise.race` with a timer. The controller keeps the existing validation and rate limiter. `server.ts` starts the worker unless `RUN_WORKER=false` and closes queue and worker during shutdown; `worker.ts` is a standalone entry that starts only the worker with the same shutdown handling. Increment metrics `generation.enqueued|completed|failed|retried`.
- [ ] **Step 4: Run the new file; expected PASS** and the process exits on its own. Then the full suite.

### Task 2: Frontend generator states

**Files:** Modify `frontend/src/services/api.ts`, `frontend/src/pages/useDashboard.ts`, `frontend/src/pages/DashboardPage.tsx`; Create `frontend/src/services/generation.ts` and `generation.test.ts`.

**Interfaces:**
- Consumes: `POST /quizzes/generate` (202 `{jobId}` / 409 `{jobId}`), `GET /jobs/:id`.
- Produces: `waitForDraft(start, getJob, { intervalMs, maxMs, onStatus })` in `generation.ts` — polls until `done` (returns the draft) or `failed` (throws `Error`) or `maxMs` elapsed (throws); calls `onStatus('queued'|'running')`.

- [ ] **Step 1: Write failing Vitest tests** for `waitForDraft`: resolves with the draft after queued → running → done; throws on `failed`; throws on timeout; reports statuses in order.
- [ ] **Step 2: Run; FAIL.** **Step 3: Implement** `waitForDraft`, `api.ts` helpers (`startGeneration`, `getJob`), and wire `useDashboard`: `handleGenerate` calls them, exposes `generationStatus` (`idle|queued|running|failed`); on `409` it attaches to the returned job. `DashboardPage` shows "Queued", "Generating…", and on failure the error with a Retry button (existing `aria-live` region style). **Step 4:** `npm run lint && npm test && npm run build` pass.

### Task 3: Prometheus metrics

**Files:** Modify `backend/src/services/metrics.ts`, `backend/src/app.ts`; Test `backend/tests/observability.test.cjs`.

**Interfaces:** Produces `prometheusText(): string` and `GET /metrics/prometheus` (same token guard as `/metrics`, `Content-Type: text/plain; version=0.0.4`). Counter `a.b` → `quizarena_a_b_total`; gauge → `quizarena_a_b`; timing → `quizarena_a_b_ms_count`, `_sum`, `_max`. Names have non-`[a-zA-Z0-9_]` characters replaced by `_`.

- [ ] **Step 1: Failing tests:** `prometheusText` renders each kind with `# TYPE` lines and correct values after `increment/setGauge/observe`; the endpoint is 404 without a token configured, 401 without the bearer, 200 with it and parses as lines of `name value`. **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS + suite.

### Task 4: OpenAPI spec, docs route, coverage test

**Files:** Create `backend/openapi.yaml`, `backend/src/routes/docsRoutes.ts`, `backend/tests/openapi.test.cjs`; Modify `backend/src/app.ts`, `backend/package.json` (`swagger-ui-dist`, `yaml`), `backend/Dockerfile` (copy `openapi.yaml`), `backend/.dockerignore`.

**Interfaces:** Produces `GET /api/docs` (HTML, no inline script so the default CSP holds), `GET /api/docs/openapi.json`, static swagger assets under `/api/docs/assets/`. Test helper `listRoutes(app)` returns `"METHOD /full/path"` strings with `:id` written as `{id}`.

- [ ] **Step 1: Failing test:** every route from `listRoutes(app)` (all `/api/*` routes plus `/health`, `/ready`, `/metrics`, `/metrics/prometheus`) has a matching `paths` entry and method in the spec, and every spec entry maps to a real route; the spec parses; `/api/docs` returns HTML and `/api/docs/openapi.json` returns the same document as JSON; `GET /api/docs` sends no inline `<script>` body.
- [ ] **Step 2:** FAIL. **Step 3:** write the spec for every route (request/response shapes, bearer auth scheme, error shape `{error}`), the docs router, and the test helper. **Step 4:** PASS + suite.

### Task 5: Frontend image, root compose, live check

**Files:** Create `frontend/Dockerfile`, `frontend/nginx.conf`, `frontend/.dockerignore`, `docker-compose.yml` (repo root), `.env.example` (repo root); Modify `.gitignore`.

**Interfaces:** `docker compose up -d --build --wait` (after `cp .env.example .env`) gives the app at `http://localhost:8080`: nginx serves the built frontend, proxies `/api/` and `/socket.io/` (WebSocket upgrade) to the backend; the backend sees `FRONTEND_ORIGIN=http://localhost:8080`. Services: `postgres`, `redis` (password), one-shot `migrate`, `backend`, `frontend`.

- [ ] **Step 1:** write the files (frontend build args `VITE_API_URL=http://localhost:8080/api`, `VITE_SOCKET_URL=http://localhost:8080`; SPA fallback to `index.html`; non-root nginx image variant).
- [ ] **Step 2: Verify live:** start with a temporary env file; `curl` `/` returns the app HTML, `/api/docs` returns docs, `/ready` through nginx is ready; register a user, create a quiz, enqueue generation (no provider key, so expect the job to end `failed` with the generic error after retries, proving the queue path) and run the 40-bot `load-tests` game through port 8080 to prove WebSocket proxying; stop everything.

### Task 6: DEPLOY.md, docs, roadmap

**Files:** Create `DEPLOY.md`; Modify `README.md`, `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (A2, A3 → Done), `PROJECT_AUDIT.md` (note), `backend/.env.example`.

- [ ] DEPLOY.md: every environment variable (backend, frontend build args, compose), migration step, `/health` vs `/ready`, metrics endpoints, running a separate worker, scaling pointers to the README. README: replace the generation description, add API docs and queue notes, and the root compose quick start. Final checks: backend build + full tests, frontend lint/test/build, image builds; remove temp files and containers; notify.
