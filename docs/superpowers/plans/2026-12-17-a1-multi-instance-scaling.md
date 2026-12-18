# A1: Run One Game Across Two Servers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two backend processes serve the same games at once: broadcasts reach every player, each scheduled transition runs on exactly one process, rate limits are shared, and a game survives one process being killed.

**Architecture:** Socket.IO uses the Redis Streams adapter (keeps connection-state recovery). The scheduler claims due sessions through a short database lease (`FOR UPDATE SKIP LOCKED`); the existing conditional `UPDATE`s remain the correctness guarantee and the lease only removes duplicated work. HTTP rate limits move to a Redis store. A small Docker setup (2 backends + nginx) and an extended load harness prove it, including killing one backend mid-game.

**Tech Stack:** Node 24, TypeScript, Socket.IO 4.8, `@socket.io/redis-streams-adapter@0.3.1`, `rate-limit-redis@4.3.1`, ioredis 5, PostgreSQL 16, Redis 7, nginx, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (section A1). Background: `PROJECT_AUDIT.md` finding 26.

## Global Constraints

- Keep the current stack and one repository. Schema changes only in a new numbered migration; never edit `init.sql`.
- Every behaviour ships with a test that runs in CI (backend integration tests use real PostgreSQL and Redis via `QUIZ_TEST_DATABASE_URL` and `QUIZ_TEST_REDIS_PORT`).
- Logs stay privacy-safe: no nicknames, PINs, answers or tokens. The new `instance` field is not personal data.
- Lease length: **5 s** (`SCHEDULER_LEASE_MS`, default 5000). Scheduler poll interval stays **100 ms**.
- Pinned versions: `@socket.io/redis-streams-adapter@0.3.1`, `rate-limit-redis@4.3.1` (6.x needs `express-rate-limit` >= 8.6; this project uses 7.5.1 and must not be upgraded in this batch).
- Clients stay WebSocket-only (`transports: ['websocket']`), so nginx needs **no** sticky sessions.
- The owner commits at the end of the batch. Tasks end with a checkpoint run, not a commit.
- Existing tests must keep passing. Currently: backend 25 tests (0 skipped with services), frontend 11.

## Review Focus

Input classes and failure modes the spec implies; each line has a test in the owning task.

1. A transition is slow and its lease expires, so a second instance runs the same session: still exactly one `question_start` (Task 2).
2. Two instances accidentally configured with the same `INSTANCE_ID`: transitions still run once (Task 2).
3. Redis fails while a rate-limited route is hit: the request is allowed, not a 500 (Task 4).
4. A client drops and reconnects to the *other* instance: the session resumes or the client can rejoin with its resume token (Tasks 3 and 5, verified live in Task 7).
5. The instance holding the **host** socket is killed: the host reconnects, re-joins and the game still ends with correct standings (Tasks 5 and 7).

Known limitation, documented not fixed: after a hard kill, the Redis presence hash keeps entries for the dead instance's players until they rejoin, so the host's online roster can be briefly stale. Scores and results are unaffected.

---

### Task 1: Instance identity, claim columns, test preload

**Files:**
- Create: `backend/src/config/instance.ts`
- Create: `backend/src/db/migrations/003_scheduler_leases.sql`
- Create: `backend/tests/setup.cjs`
- Modify: `backend/package.json` (test script), `backend/src/services/logger.ts`, `backend/src/app.ts` (`/health`), `backend/.env.example`
- Test: `backend/tests/migrations.test.cjs`, `backend/tests/observability.test.cjs`

**Interfaces:**
- Produces: `INSTANCE_ID: string`, `SCHEDULER_LEASE_MS: number` (from `config/instance.ts`); columns `game_sessions.claimed_by TEXT NULL`, `game_sessions.claim_until TIMESTAMPTZ NULL`; every log line carries `instance`; `GET /health` returns `{ status, timestamp, instance }`.

- [ ] **Step 1: Write failing tests.** In `migrations.test.cjs` add assertions that, after running every migration twice, `information_schema.columns` lists `claimed_by` and `claim_until` on `game_sessions`. In `observability.test.cjs` add `a log line carries the instance ID` (the parsed line has `instance` equal to `require('../src/config/instance').INSTANCE_ID`) and `/health reports the serving instance` (response JSON `instance` equals `INSTANCE_ID`).
- [ ] **Step 2: Run** `cd backend && node --require ts-node/register --test --test-concurrency=1 tests/migrations.test.cjs tests/observability.test.cjs` with the service env vars; expected: the new tests FAIL.
- [ ] **Step 3: Implement** `config/instance.ts`: `INSTANCE_ID = process.env.INSTANCE_ID?.trim() || \`${os.hostname()}-${process.pid}\``; `SCHEDULER_LEASE_MS` = `Number(process.env.SCHEDULER_LEASE_MS)` if a positive integer, else `5000`. Migration `003`: `ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS claimed_by TEXT, ADD COLUMN IF NOT EXISTS claim_until TIMESTAMPTZ;`. Add `instance: INSTANCE_ID` to the object `logger.write` serialises; add `instance` to the `/health` body. Document `INSTANCE_ID`, `SCHEDULER_LEASE_MS`, `RATE_LIMIT_STORE` in `.env.example`.
- [ ] **Step 4: Add the test preload.** `tests/setup.cjs` sets `process.env.RATE_LIMIT_STORE ??= 'memory'` and `process.env.JWT_SECRET ??= 'local-test-only'`. Change the `test` script to `node --require ts-node/register --require ./tests/setup.cjs --test --test-concurrency=1 tests/*.test.cjs`. (Used by Task 4; harmless now.)
- [ ] **Step 5: Run the two test files again;** expected: PASS. Then run the full suite; expected: 25+new tests pass.

---

### Task 2: Lease-based scheduler claiming

**Files:**
- Modify: `backend/src/services/scheduler.service.ts`
- Create: `backend/tests/scheduler-lease.test.cjs`
- Test: existing `backend/tests/observability.test.cjs` must still pass unchanged (its mocks return rows for any query; if the extra release query breaks the third test's `calls` counter, adjust that mock to return `{ rows: [] }` for every query after the first).

**Interfaces:**
- Consumes: `INSTANCE_ID`, `SCHEDULER_LEASE_MS` (Task 1); columns from migration `003`.
- Produces:
  - `type DueSession = { id: number; pin: string; phase: string; current_question_index: number; late_ms: number }`
  - `claimDueSessions(instanceId: string, leaseMs: number): Promise<DueSession[]>`: one statement; selects up to 100 rows with `due_at <= clock_timestamp()` and (`claim_until IS NULL` or `claim_until < clock_timestamp()`), ordered by `due_at`, `FOR UPDATE SKIP LOCKED`; sets `claimed_by`, `claim_until = clock_timestamp() + leaseMs`; returns the claimed rows with `late_ms` computed from `due_at`.
  - `releaseClaim(sessionId: number, instanceId: string): Promise<void>`: sets both columns NULL where `id` matches and `claimed_by = instanceId`.
  - `runDueTransitions(namespace: GameNamespace, options?: { instanceId?: string; leaseMs?: number }): Promise<void>` (defaults from Task 1) and `startScheduler(namespace, options?)` passing the options through.

- [ ] **Step 1: Write the failing integration tests** in `scheduler-lease.test.cjs` (skipped without `QUIZ_TEST_DATABASE_URL`; same temp-schema pattern as `lobby-lifecycle.test.cjs`: apply all migrations, mock `pool.query` and `pool.connect` to the schema pool). Seed a quiz with 2 questions and, per test, sessions with `status = 'in_progress'`. Use a fake namespace that records `[instance, pin, event]` for each `to(pin).emit(event)`. Tests:
  - `two schedulers process each due session once`: 6 sessions in `phase = 'final'` with `due_at` in the past; run `Promise.all([runDueTransitions(nsA, { instanceId: 'A' }), runDueTransitions(nsB, { instanceId: 'B' })])`; assert exactly 6 `game_over` events in total and all `claimed_by` NULL afterwards. Repeat with both options using `instanceId: 'same'`; same assertions.
  - `a live lease is respected and an expired lease is taken over`: one due `countdown` session with `claimed_by = 'dead'`, `claim_until` one minute ahead: running as `'B'` emits nothing and leaves the row unchanged; after setting `claim_until` one second in the past, running as `'B'` emits one `question_start`.
  - `the claim is released after a transition`: after a `countdown` to question transition, `claimed_by` and `claim_until` are NULL.
  - `a failed transition releases the claim so the retry runs immediately`: wrap the mocked `pool.query` to throw once when the SQL contains `SET phase = 'question'`; the first run emits nothing and leaves `claimed_by` NULL; the second run emits one `question_start`.
  - `an expired lease cannot cause a duplicate question`: 10 due `countdown` sessions, both instances called concurrently with `leaseMs: 1`; exactly 10 `question_start` events in total.
- [ ] **Step 2: Run** `node --require ts-node/register --require ./tests/setup.cjs --test tests/scheduler-lease.test.cjs` with the service env vars; expected: FAIL (`claimDueSessions` etc. missing, duplicate `game_over`).
- [ ] **Step 3: Implement** the interfaces above in `scheduler.service.ts`. `runDueTransitions` becomes: claim, run each transition as today (keeping the metrics, `failedAttempts` and logging added in the previous batch), and in a `finally` call `releaseClaim`; a failing release is logged at `warn` and ignored (lease expiry covers it). Add `increment('scheduler.claims', claimed.length)` when the claim is non-empty. Update the file's top comment to say the lease only prevents duplicated work and that correctness comes from the conditional `UPDATE`s in `closeRound` and `advanceToQuestion`.
- [ ] **Step 4: Run the new test file, then `observability.test.cjs`;** expected: PASS.
- [ ] **Step 5: Checkpoint:** full backend suite with the service env vars; expected: all pass, 0 skipped.

---

### Task 3: Redis Streams adapter for Socket.IO

**Files:**
- Modify: `backend/src/socket/index.ts`, `backend/package.json` (dependencies)
- Create: `backend/tests/multi-instance-socket.test.cjs`

**Interfaces:**
- Consumes: the shared ioredis client `redis` from `config/redis.ts`.
- Produces: `initSocket(httpServer)` unchanged in signature, now constructing the server with `adapter: createAdapter(redis, { streamName: 'quizarena:sio', channelPrefix: 'quizarena:sio', sessionKeyPrefix: 'quizarena:sio:session:', onlyPlaintext: true })`.

- [ ] **Step 1: Install:** `cd backend && npm install --save-exact @socket.io/redis-streams-adapter@0.3.1 && npm install --save-dev socket.io-client@^4.8.3` (the client is already present transitively; declare it).
- [ ] **Step 2: Write the failing tests** in `multi-instance-socket.test.cjs` (skip unless `QUIZ_TEST_REDIS_PORT`; assert `redis.options.port` equals it, like `game-boundaries.test.cjs`). Helper: start two `http.Server`s on port 0, call `initSocket` on each, and in each `io.of('/game').on('connection', async socket => { await socket.join('R'); await socket.join('R:host'); socket.emit('joined'); })`; connect real `socket.io-client` sockets (`transports: ['websocket']`) to `/game` and wait for `joined`. Tests:
  - `a broadcast on one server reaches a room joined through the other server`: client 1 on server A, client 2 on server B; `ioA.of('/game').to('R').emit('probe', 1)`; client 2 receives `probe`; then the reverse direction.
  - `a room that exists on both servers receives each broadcast once`: both clients in `R`, emit from A, each client counts exactly one `probe`.
  - `a client resumes its session on the other server after an abrupt disconnect`: client with `connectionStateRecovery` (the server option is already set); set a value in `socket.data` server-side, force-close the client transport (`client.io.engine.close()`), point the manager at server B (`client.io.uri = <B url>`), wait for reconnect, and assert `client.recovered === true`. **If overriding `manager.uri` does not redirect the reconnect in this client version, replace the redirect with a second client created with `auth: { pid, offset }` copied from the first (Socket.IO's recovery handshake fields), and note the chosen route in a comment.**
  - `closing a server closes its adapter connections`: after `io.close()` for both servers and `redis.disconnect()`, the test process exits on its own (no `--test-force-exit`).
- [ ] **Step 3: Run** the file with the service env vars; expected: FAIL (broadcast does not cross servers).
- [ ] **Step 4: Implement** the adapter option in `initSocket` (import `createAdapter` from the package, reuse `redis`). Remove nothing else; update the comment above `connectionStateRecovery` to say sessions are stored in Redis by the adapter.
- [ ] **Step 5: Run the file again;** expected: PASS. Then run the full suite; expected: all pass.

---

### Task 4: Shared HTTP rate-limit store

**Files:**
- Create: `backend/src/middleware/rateLimitStore.ts`, `backend/tests/rate-limit-shared.test.cjs`
- Modify: `backend/src/middleware/rateLimiter.ts`, `backend/src/app.ts` (global limiter), `backend/package.json`

**Interfaces:**
- Produces: `rateLimitStore(name: string): Store | undefined` — returns `undefined` when `process.env.RATE_LIMIT_STORE === 'memory'` (library default), otherwise a `RedisStore` from `rate-limit-redis` using `sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args)` and `prefix: \`rl:${name}:\``. Every limiter passes `store: rateLimitStore('<name>')` and `passOnStoreError: true` (names: `global`, `generate`, `login-account`, `login-ip`, `register`).

- [ ] **Step 1: Install:** `npm install --save-exact rate-limit-redis@4.3.1`.
- [ ] **Step 2: Write failing tests** in `rate-limit-shared.test.cjs` (skip unless `QUIZ_TEST_REDIS_PORT`; set `process.env.RATE_LIMIT_STORE = 'redis'` before requiring; give each test fresh keys by deleting `rl:*` keys in `t.after`):
  - `limits are shared between two processes`: load `../src/middleware/rateLimiter` twice, purging its `require.cache` entry between loads, so the two copies hold separate in-process state (as two servers would). Mount `loginAccountLimiter` from each copy on its own tiny Express app (`express.json()`, `POST /login` returning 401). Send 6 requests with the same body email to app 1 and 4 to app 2: all ten return 401 and the eleventh (to app 2) returns 429.
  - `a different account is not limited`: after the above, another email returns 401 on app 1.
  - `a Redis failure lets the request through`: mock `redis.call` to reject; a request to a limited route returns 401 (the route's own answer), not 500.
- [ ] **Step 3: Run;** expected: FAIL (memory store, so the eleventh request is 401).
- [ ] **Step 4: Implement** the factory and wire each limiter in `rateLimiter.ts` and the global limiter in `app.ts`. Anything other than `'memory'` selects Redis.
- [ ] **Step 5: Run the new file, then the full suite** (preload from Task 1 keeps other tests on the memory store); expected: PASS.

---

### Task 5: Load harness: reconnecting bots, chaos hook, standings check

**Files:**
- Modify: `load-tests/load-test.js`, `load-tests/README.md`

**Interfaces:**
- New environment options (all optional): `CHAOS_CMD` (shell command, run once when the host receives the first `question_start`), `RECONNECT=1` (implied by `CHAOS_CMD`).
- New stats fields: `reconnected`, `chaosDisconnects`, `standingsMatch` (boolean in the result file and `violations` when false).

- [ ] **Step 1: Bots reconnect.** When `RECONNECT` is on, create bot sockets with `reconnection: true, reconnectionDelay: 500`. On every `connect` after the bot has a registration, emit `rejoin_room { playerId, pin, resumeToken }` (values from its `player_registered`) and count `reconnected`. Count a disconnect after registration as `chaosDisconnects` in chaos mode, `unexpectedDisconnects` otherwise. Answer on `question_start` **and** on `reconciled` when `phase === 'question'` and `myAnswer === null`; never answer the same `questionIndex` twice (a per-bot `Set`).
- [ ] **Step 2: Host reconnects.** In the game scenario create the host socket with the same reconnection settings and re-emit `join_as_host { pin, token }` on every `connect`.
- [ ] **Step 3: Chaos hook.** On the host's first `question_start`, if `CHAOS_CMD` is set, run it once with `child_process.exec` and log its stdout/stderr and exit code under `detail.chaos`.
- [ ] **Step 4: Standings check (every game run).** Each bot stores the `finalLeaderboard` from `game_over`. After the game, fetch `GET /api/game/{pin}/results` with the host token and build `nickname → score`; `standingsMatch` is true when every bot that saw `game_over` saw the same standings as the stored results. Add a violation when false. In chaos mode replace the "answers accepted" threshold with: `chaosDisconnects - reconnected` must be 0.
- [ ] **Step 5: Verify against a single local server** (no Docker): start PostgreSQL, Redis and `node dist/server.js` as in the earlier batches, then run the game scenario with 10 bots; expected: `PASSED all thresholds`, `standingsMatch: true`. Update `load-tests/README.md` with the new options and counters.

---

### Task 6: Two-server Docker demo

**Files:**
- Create: `backend/Dockerfile`, `backend/.dockerignore`, `deploy/scale/docker-compose.yml`, `deploy/scale/nginx.conf`, `deploy/scale/chaos.sh`, `deploy/scale/.env.example`

**Interfaces:**
- Produces: `docker compose -f deploy/scale/docker-compose.yml --env-file <env> up -d --build --wait` brings up `postgres`, `redis` (password), a one-shot `migrate` job, `backend1` and `backend2` (`INSTANCE_ID=backend-1` / `backend-2`, port 3001 inside), and `nginx` publishing `127.0.0.1:8080`. `deploy/scale/chaos.sh <seconds-or-event>` is a wrapper used by Task 7 to run the harness with `CHAOS_CMD="docker compose -f deploy/scale/docker-compose.yml kill backend2"`.

- [ ] **Step 1: `backend/Dockerfile`:** two stages on `node:24-alpine`. Build stage: `npm ci`, `npm run build`. Runtime stage: `npm ci --omit=dev`, copy `dist`, run as the non-root `node` user, `CMD ["node", "dist/server.js"]`, `HEALTHCHECK` using `wget -qO- http://localhost:3001/ready`. `.dockerignore` excludes `node_modules`, `dist`, `.env`, `tests`.
- [ ] **Step 2: `nginx.conf`:** `upstream backend { server backend1:3001; server backend2:3001; }`; `map $http_upgrade $connection_upgrade`; one `location /` with `proxy_pass http://backend`, `proxy_http_version 1.1`, `Upgrade`/`Connection` headers, `Host` and `X-Forwarded-For` headers, `proxy_read_timeout 3600s`, `proxy_next_upstream error timeout`.
- [ ] **Step 3: Compose file:** Postgres 16 and Redis 7 with health checks (Redis started with `--requirepass`), `migrate` runs `node dist/db/migrate.js` and must complete before the backends start (`depends_on … condition: service_completed_successfully`), both backends share environment (`POSTGRES_*`, `REDIS_HOST=redis`, `REDIS_PASSWORD`, `JWT_SECRET`, `NODE_ENV=production`, `FRONTEND_ORIGIN`, `METRICS_TOKEN`), nginx `depends_on` both backends healthy. Provide `.env.example` with placeholder values and no real secrets.
- [ ] **Step 4: `chaos.sh`:** a short Bash script (`set -euo pipefail`) that takes the host token and quiz ID as arguments, exports `CHAOS_CMD`, and runs `node load-tests/load-test.js` with `SCENARIO=game`, `TARGET_URL=http://localhost:8080`.
- [ ] **Step 5: Verify:** build and start the stack with a temporary env file in the scratchpad directory; expected: all services healthy, the `migrate` container exits 0. `curl` `http://localhost:8080/health` ten times; expected: both `backend-1` and `backend-2` appear in the `instance` field. Stop the stack with `down -v` afterwards.

---

### Task 7: Prove it, document it, update the roadmap

**Files:**
- Modify: `README.md` (replace the "Single server instance" bullet with a "Scaling" section), `PROJECT_AUDIT.md` (finding 26 note), `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (status table), `load-tests/README.md` (verified runs)

- [ ] **Step 1: Normal run through nginx.** Bring the stack up (Task 6), register a host and create a 3-question quiz through `http://localhost:8080/api`, then `SCENARIO=game TARGET_URL=http://localhost:8080 HOST_TOKEN=… QUIZ_ID=… MAX_USERS=40 node load-tests/load-test.js`. Expected: `PASSED all thresholds`, every bot joined, all answers accepted, all bots saw `game_over`, `standingsMatch: true`. Show per-instance evidence: `docker compose logs backend1 backend2` filtered to `player_joined` counts per `instance`, and each instance's `/metrics` `scheduler.transitions.*` (their sum equals the transitions of one game).
- [ ] **Step 2: Chaos run.** Same command with `CHAOS_CMD="docker compose -f deploy/scale/docker-compose.yml kill backend2"` and `MAX_USERS=40`. Expected: backend2 is killed during question 1; `chaosDisconnects` equals `reconnected`; every registered bot sees `game_over`; `standingsMatch: true`; violations empty. If the game stalls, record the stall duration (the lease length bounds it at about 5 s).
- [ ] **Step 3: Repeat chaos killing `backend1`** to cover the other instance holding the host socket in at least one of the two runs; record which instance held the host (from the `join_as_host_*` log order or `instance` field).
- [ ] **Step 4: Documentation.** README: replace the single-instance paragraph with a Scaling section (how it works in 4 lines, how to run `deploy/scale`, the measured results from Steps 1–3 labelled with date and scale, the stale-roster limitation). `PROJECT_AUDIT.md`: add a line under the 22–29 batch note that finding 26 is now implemented and verified. Roadmap status table: A1 → Done, with the date. Load-test README: add the verified runs.
- [ ] **Step 5: Final checks:** `cd backend && npm run build && npm test` with service env vars (expected: all pass, 0 skipped), `cd frontend && npm run lint && npm test && npm run build` (expected: unchanged and passing). Remove temporary env files and containers.
- [ ] **Step 6: Notify** the owner with the push notification: A1 done, what was verified, and a reminder to commit.
