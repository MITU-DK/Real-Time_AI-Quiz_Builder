# Quizmat upgrade roadmap (A → B → C)

The app was called QuizArena until 2026-12-18; older plans and this file's name still use that name.

Written 17 December 2026, after audit findings 01–42 were fixed (see `PROJECT_AUDIT.md`).

## Why

Quizmat is a resume project. The owner will apply to whichever role opens first, in this order of priority:

1. **Backend** (primary)
2. **Full-stack**
3. **AI/ML**

The engineering underneath is now solid (durable scoring, recovery, scheduler, tests, CI), but the product is one loop: generate a quiz, share a PIN, play, finish. The upgrade should make one project hold up in a backend interview first, while every step also adds something visible for full-stack and, last, AI roles.

**Success:** every feature below gives one honest resume line backed by a test or a reproducible demo, and the README can show each one.

## Goals, non-goals, anti-goals

- **Goals:** horizontal scaling with proof; queue-based background work; a production-style packaged deployment; a small but useful post-game report; two new ways to play; AI that works from the teacher's own material.
- **Non-goals:** payments, native mobile apps, microservices, Kubernetes, user roles beyond host and player.
- **Anti-goals (a failure even if it works):**
  - Claims in the README that no test or demo backs up.
  - Analytics heavy with statistics or formulas. The owner wants plain counts only.
  - A feature that breaks the existing guarantees: one score per answer, recoverable games, owner-only results.
  - Drift: starting a feature that is not on this roadmap without updating it first.

## Constraints

- Keep the current stack: Node.js + Express + Socket.IO + PostgreSQL + Redis on the backend; React + Vite + Zustand + Tailwind on the frontend; one repository.
- New schema changes go in numbered migrations (`backend/src/db/migrations/00N_*.sql`). `init.sql` is never edited again.
- Every feature ships with tests that run in CI (backend integration tests against real PostgreSQL and Redis).
- Logs stay privacy-safe: no nicknames, PINs, answers or tokens.
- Library behaviour named below is checked against the installed version before it is relied on.

## Approaches considered

| Approach | Strength | Weakness | Decision |
|---|---|---|---|
| **A: backend depth first** (scaling, job queue, packaging), then product, then AI | Strongest backend interview story; every later feature builds on it (the queue powers AI) | UI changes come later | **Chosen** by the owner |
| B: product features first (team mode, homework, analytics) | App looks bigger quickly | Weak answer to "what hard engineering did you do?" | Second |
| C: AI first (PDF to quiz, explanations) | Impressive demo | Not the priority role | Third |

Order: **A → B → C**.

---

## Phase A: backend depth

### A1. Run one game across two servers (horizontal scaling)

**Problem today:** Socket.IO uses the in-memory adapter, so a broadcast reaches only sockets on the same process. Every instance's scheduler would pick up the same due game, so transitions run twice (round close is guarded, but `game_over` and cleanup would repeat). HTTP rate limits live in each process's memory.

**Approaches:**

| Option | Trade-off | Decision |
|---|---|---|
| **Redis Streams adapter + scheduler lease** | More code; keeps Socket.IO connection-state recovery (30 s quick reconnect), which the app already relies on | **Chosen (recommended, confirm at A1 start)** |
| Redis pub/sub adapter + lease | Simpler, but that adapter does not support connection-state recovery | Rejected |
| Leader election (one scheduler instance) | Least code; slow failover and one process does all game work | Rejected |

**Build:**
- `@socket.io/redis-streams-adapter` on the `/game` namespace, with the existing Redis connection settings.
- Scheduler claims due sessions with a lease. Migration `003` adds `claimed_by TEXT` and `claim_until TIMESTAMPTZ` to `game_sessions`. Claiming is one statement: select due, unclaimed or expired rows `FOR UPDATE SKIP LOCKED`, set the lease (5 s), return them. A crashed instance's lease expires and another instance takes over.
- Each process gets an instance ID (`INSTANCE_ID` env, else hostname + PID). It is written into logs and the lease.
- HTTP rate limits move to a shared Redis store (`rate-limit-redis`).
- `docker-compose.scale.yml`: 2 backend containers + nginx in front (round-robin; clients already use WebSocket-only transport, so no sticky sessions needed; verify).
- Load harness: `TARGET_URL` through nginx; a `CHAOS=1` option that kills one backend mid-game. Bots in chaos mode reconnect and rejoin with their resume token.

**Done when:**
- An integration test runs two schedulers against one database and every transition happens exactly once.
- The game scenario through nginx with 2 instances: every bot joins, every answer is accepted, every bot sees every `question_start` and `game_over`.
- Chaos run: one instance killed mid-question; the game finishes; every bot sees `game_over`; final standings match the stored results.
- README's "single instance" note is replaced by the scaling section with these results.

**Resume line:** *Scaled real-time game servers horizontally with a Redis Streams adapter and lease-based job claiming (PostgreSQL `SKIP LOCKED`); verified failover by killing a node mid-game.*

### A2. Background job queue for AI generation

**Problem today:** `POST /api/quizzes/generate` waits for the AI provider inside the HTTP request. A slow or failed provider call ties up the request and gives no retry.

**Build:**
- BullMQ queue `quiz-generation` on the existing Redis.
- `POST /api/quizzes/generate` validates input, enqueues, returns `202 { jobId }`.
- `GET /api/jobs/:id` returns `queued | running | done | failed`, plus the draft or an error. Jobs are owner-scoped.
- Worker: retries with exponential backoff (3 attempts), per-attempt timeout, at most one running job per host, result kept for 1 hour.
- The worker runs in-process by default and as a separate process with `npm run worker` (shows the queue split for scaling).
- Frontend: generator shows Queued → Generating → Draft ready / Failed (retry). Polling every 1.5 s (socket push is optional, builder's call).

**Done when:** tests cover success, a provider failure that succeeds on retry, a permanent failure, another host's job (404), and one-job-per-host. The UI shows each state.

**Resume line:** *Moved AI generation to a Redis-backed job queue (BullMQ) with retries, timeouts and per-user concurrency limits.*

### A3. Production packaging, API docs, metrics

**Build:**
- Multi-stage Dockerfiles: backend (build, then slim runtime with production deps) and frontend (build, then nginx serving static files).
- Root `docker-compose.yml`: PostgreSQL, Redis, migration job, backend, frontend. `docker compose up` gives a working app at `http://localhost:8080`.
- OpenAPI 3 spec (`backend/openapi.yaml`) for every REST route, served at `/api/docs`. A test fails if a route exists without a spec entry.
- `/metrics` also offered in Prometheus text format (the existing JSON stays).
- `DEPLOY.md`: environment variables, migration step, health and readiness probes, scaling notes.

**Done when:** a fresh clone plus `docker compose up` reaches a working sign-in page, and the route-coverage test passes.

**Resume line:** *Containerised the full stack with multi-stage Docker builds, OpenAPI documentation and Prometheus metrics.*

---

## Phase B: full-stack product

### B1. Simple post-game report

Plain counts only, no statistics.

**Build:**
- `GET /api/game/:pin/report` (owner only). Per question: number answered, % correct, average answer time, answer count for each option, the most chosen wrong option. Per player: correct answers, total score.
- The results page gets two tabs: **Standings** (existing) and **Questions** (simple bars from the counts).
- "Download CSV" for standings and the per-question table.

**Done when:** an integration test checks the counts on a seeded game, including a question nobody answered and a player who answered nothing.

### B2. Homework mode (self-paced)

**Build:**
- Host creates an assignment from a quiz with a deadline. It gets a share code and link (`/a/:code`).
- Students enter a name and play alone: one question at a time, timed by the server, one attempt per name per assignment. *(Builder's call, recorded: a name must be unique within an assignment, so a second "Rahul" is asked to pick another name; a resume token in the browser lets the same student continue after a refresh, as in live games.)*
- Uses the same scoring rules as live games. New tables: `assignments`, `assignment_attempts`, `attempt_answers` (migration).
- Host sees submissions and a leaderboard. After the deadline, new attempts are refused.
- The B1 report works for assignments too.

**Done when:** tests cover the deadline, a duplicate name, an answer after the question timer, and a resumed attempt after refresh.

### B3. Team mode

**Build:**
- In the lobby the host turns on teams (2–4). Players are auto-balanced; the host can move a player.
- Team score is the **average** of its members' scores, so bigger teams get no advantage.
- The results and leaderboard screens show team standings beside individual ones.

**Done when:** tests cover uneven team sizes, a player who joins late, and a team whose members all leave.

### B4. Live extras

- **Streak bonus:** fixed +50 points per consecutive correct answer, capped at +150. Shown on the player screen. Stored in the response row, so results stay reproducible.
- **Emoji reactions:** players send one of five emoji; the host screen shows them floating. Rate-limited per player, not stored.
- **Projector view:** `/host/:pin/screen`, a large-text, read-only view for a classroom screen.

### B5. End-to-end tests

Playwright in CI: a host signs in, creates a quiz (AI mocked), two browser players join, play every question, and both see final standings that match the stored results.

---

## Phase C: AI

### C1. Quiz from the teacher's own material

**Build:**
- Upload a PDF or text file (at most 5 MB, 30 pages) or paste text. Text is extracted on the server (`pdf-parse` for PDFs).
- Text is split into chunks. Generation runs through the A2 queue. Each question carries a short **source snippet** from the material.
- The existing draft review screen shows the snippet next to each question, so the teacher can check it.
- Raw uploads are not kept after generation.

**Done when:** tests cover a PDF, a plain-text upload, a too-large file, an empty or scanned (no text) PDF with a clear error, and snippets that really appear in the source text.

### C2. Answer explanations

- Generated with the questions (new `explanation` column, editable in review and in the quiz editor).
- Shown to players on the results screen after each question. Nothing is generated during a live game, so there is no added latency.

### C3. Class weak-spots summary

- On the B1 report, a button "Summarise for me": the AI receives only the per-question counts and question text (no names) and writes three short bullet points on what the class struggled with.
- Cached per game and regenerated only on request.

---

## Phase D: depth for the person using it (approved 2026-12-18)

The engine is deep but the product showed one question type, one game and AI-only quizzes. Four batches, in order.

| Batch | Contents | Done when |
|---|---|---|
| 8 (D1) | **Quiz builder.** Write a quiz by hand; add, remove, duplicate, reorder questions; duplicate a quiz; question images; AI rewrite of one question. Question types: multiple choice (2 to 4), true/false, choose all that apply, type the answer, put in order | Every type is graded the same live and in homework, no answer reaches a player before the round closes, and editing a played quiz leaves its old reports unchanged |
| 9 (D2) | **Heist mode.** A right answer opens a chest: points, or steal from a player | Simultaneous steals from one player never create or lose points (tested with parallel requests) |
| 10 (D3) | **Public library** and landing page: publish, search, copy to my account | Search uses an index, pages are stable, and a private quiz is never listed |
| 11 (D4) | **Smart practice:** wrong questions return after 1, 3 and 7 days | The schedule is a plain rule with tests, no formula |

### D1 decisions

- **Versions, not edits in place.** Responses point at questions with `ON DELETE CASCADE`, so removing a question would erase past answers. When a played (or assigned) quiz changes, its current questions move to an archived copy (`quizzes.version_of`), past games and assignments are pointed at that copy, and the live quiz gets new rows. Every existing report query keeps working. Rejected: soft-deleted questions (every query would need a filter, and reordering would still change old reports).
- **One grading function, in SQL** (`grade_answer`). The live path grades inside the insert that holds the session lock; homework calls the same function.
- **Put in order** is stored already shuffled with the right order as the key, so the browser never receives the right order early.
- **Images** are in PostgreSQL behind `/api/images/:id`, so several backends serve them with no new service. The browser resizes and re-encodes first, which also removes a phone photo's location data.
- **No partial credit:** right or wrong, like the rest of the game.

### D2 decisions

- **The host picks the game in the lobby:** Classic or Heist. It works with teams; nobody can rob a teammate.
- **Three closed chests** for every right answer, always the same three in a random order: a quarter of the question's points, half of them, and "steal up to half from a player". The server deals them when the round closes and never sends what is inside before one is picked. A chest not opened in 15 seconds is lost.
- **One row per theft.** A steal is one record with thief, victim and amount, and a score is always calculated from the records (view `participant_scores`). A theft therefore cannot create or lose points, even if the server stops in the middle.
- **Nobody goes below zero.** A steal locks the victim's row, and only then reads the balance in a new statement, so it sees every theft that finished while it waited. It takes one victim lock at most, so thefts cannot deadlock. Rejected: a stored running score (two thefts can overwrite each other) and serializable transactions with retries (more code for the same guarantee).
- **New phase `heist`** between a question and its leaderboard, driven by the same scheduler, so a host who drops out or a backend that crashes does not stop it. It ends two seconds after every chest is finished and is skipped when nobody was right.

### D3 decisions

- **Private is the default.** A quiz is public only while `published_at` is set. Every library query starts from that condition and from "not archived", so old versions of a played quiz never appear. Publishing says first what others will see: the questions and the teacher's display name.
- **The public sees questions without answers.** Students can open the library too. Answers and explanations come with a copy, which needs an account. Anyone can open one, so this keeps honest players honest; it is not a secret.
- **A copy is a separate quiz.** Later edits by the author do not change it, and it stays when the author makes theirs private. Pictures are shared, not duplicated: a teacher may use a picture they uploaded or one that came with a quiz they copied, and a picture is only cleaned up when no quiz uses it.
- **PostgreSQL full-text search with a GIN index.** It matches the start of words, all of them, in title or topic, title matches first. No language is assumed, so there is no stemming. Rejected: `ILIKE '%word%'` (cannot use an ordinary index) and a search server (one more service to run for a small list).
- **Pages continue after the last quiz seen,** not at a row number, so a quiz published meanwhile cannot repeat or hide another.
- **`/` is now a landing page** with a question to play; signing in moved to `/login`.
- **Not included:** reporting or moderating what teachers publish. It is needed before opening the site to strangers.

### D4 decisions

- **For students, after a live game or homework.** "Practise my mistakes" collects every question they got wrong or did not answer, from finished games and finished homework only, into one list.
- **The rule, in one table.** A question first comes back after 1 day. Right: it comes back after 3 days, then after 7 days, and the third right answer means learned. Wrong at any point: back to 1 day.
- **Days are calendar days where the student is,** not 24-hour periods: someone who practised at 8 pm can go on at 7 pm the next day. The browser sends its date, and the server accepts only a date that is today somewhere on Earth.
- **No account.** A list belongs to a random token kept in the browser; the server stores only its hash, and no name. Some browsers clear storage after a week without a visit, which is as long as the last wait, so the student can save a personal link. The token is in the part of the address after `#`, which browsers do not send to servers.
- **One answer moves a question one step.** The list row is locked, and a question that is not due any more is refused, so a double tap cannot skip a step.
- **A list nobody opened for 180 days is deleted,** and a student can delete theirs at any time. Rejected: reminders by email (would need an address from a child) and a teacher view of practice (it is the student's own).

---

## How we work (anti-drift rules)

1. **One batch at a time,** in this order:

   | Batch | Contents |
   |---|---|
   | 1 | A1 |
   | 2 | A2 + A3 |
   | 3 | B1 + B5 |
   | 4 | B2 |
   | 5 | B3 + B4 |
   | 6 | C1 |
   | 7 | C2 + C3 |
   | 8 | D1 quiz builder |
   | 9 | D2 heist mode |
   | 10 | D3 public library |
   | 11 | D4 smart practice |

2. **Before each batch:** a short design check against this document. If something needs to change, this document is updated first and the owner approves it.
3. **During a batch:** test first where there is behaviour to test; no unrelated refactors.
4. **Batch is done only when:** builds, lint and the full test suite pass (backend against real PostgreSQL and Redis); the "Done when" checks are shown with real output; README and this roadmap's status table are updated; the owner is notified.
5. **The owner commits** each batch before the next starts.
6. **Ideas not on this list** go to a "Later" list at the bottom, not into the current batch.

## Status

| Item | Status |
|---|---|
| Audit 01–42 | Done |
| A1 Scaling | Done 2026-12-17. Two-backend demo in `deploy/scale/`, chaos runs recorded in the README |
| A2 Job queue | Done 2026-12-17. BullMQ queue, jobs API, frontend states, tests |
| A3 Packaging, docs, metrics | Done 2026-12-17. Root compose + Dockerfiles, OpenAPI at /api/docs with route test, Prometheus, DEPLOY.md |
| B1 Report | Done 2026-12-18. Endpoint, Questions tab, CSV, tests |
| B2 Homework mode | Done 2026-12-18. Migration 004, student REST flow with server timer, host pages, report, E2E |
| B3 Team mode | Done 2026-12-18. Migration 005, lobby events, averages in events/snapshots/results, UI, E2E |
| B4 Live extras | Done 2026-12-18. Streak bonus, reactions, projector view, E2E |
| B5 E2E tests | Done 2026-12-18. Playwright full game + CI job; passes locally (full game, homework, live extras), CI run not yet seen |
| C1 Quiz from material | Done 2026-12-18. Upload/paste, PDF + text extraction, chunking, verified snippets, review UI, E2E |
| C2 Explanations | Done 2026-12-18. Migration 006, generation, review + editor, question_end + reconnect, E2E |
| C3 Weak-spots summary | Done 2026-12-18. Counts-only prompt, cached per game, lock + limiter, report button, E2E (AI faked in the browser) |
| D1 Quiz builder | Done 2026-12-18. Migration 007, five question types graded in SQL, versions of played quizzes, images, one-question AI rewrite, builder UI, E2E |
| D2 Heist mode | Done 2026-12-18. Migration 008, chests and thefts, `heist` phase, score view, race tests, lobby switch, screens, E2E |
| D3 Public library | Done 2026-12-18. Migration 009, publish, search, preview without answers, copy, landing page, E2E |
| D4 Smart practice | Done 2026-12-18. Migration 010, practice list without an account, 1/3/7 day rule, buttons after games and homework, E2E |
| AWS deployment | Files ready 2026-12-18: `deploy/aws/`, DEPLOY-AWS.md, CI job. Tested on a laptop, not on AWS yet |

## Left to the builder

- Exact lease length and polling interval (start with a 5 s lease and the current 100 ms poll).
- nginx configuration details, and whether a sticky-session fallback is needed if the WebSocket-only assumption fails.
- Whether job status is pushed over the socket or polled.
- Chart styling on the report tab.
- How snippets are matched to questions in C1 (prompting or post-matching). Decided: the model is prompted to quote, then the server verifies each quote against the source and keeps only real ones.

## Later (not scheduled)

- Student accounts with progress across games.
- Grafana dashboard for the Prometheus metrics.
- Show the explanation on the host screen / projector view, and in homework feedback (C2 shows it to live players only).
