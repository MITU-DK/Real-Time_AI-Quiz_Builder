# ⚡ Quizmat — Real-Time AI-Powered Quiz Platform

> A full-stack multiplayer quiz application. Hosts generate a quiz draft from any topic with AI, review and correct it, then run live game sessions where players compete in real time from their own devices.

[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22.13%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.x-010101?logo=socket.io)](https://socket.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)](https://redis.io/)

**🔗 Live: [quizmat.duckdns.org](https://quizmat.duckdns.org)** — running on one AWS EC2 `t4g.small` (Arm) in Sydney, with HTTPS by Caddy.

![A teacher asks the AI for a quiz on the solar system, reviews it, opens a game, and three players play it; the right side is one player's phone](docs/media/demo.gif)

*Recorded on a laptop from the real app (hence `localhost` in the join address): the teacher's screen on the left, one player's phone on the right, with the AI writing the quiz live (played at 1.2× speed). An [older video walkthrough](https://youtu.be/YTDhTV0_4sA) is from when the app was called QuizArena.*

### How it fits together

```mermaid
flowchart TB
  subgraph Clients
    direction LR
    H[Teacher's browser]
    P[Players' phones]
    S[Projector view]
  end
  Clients -->|HTTPS and WebSocket| C[Caddy: TLS, HTTP to HTTPS]
  C -->|everything else| F[Frontend: React build on nginx]
  C -->|/api, /socket.io| B
  subgraph Node[One Node process]
    direction LR
    B[API: Express and Socket.IO]
    SCH[Game scheduler: every 100 ms, with a lease]
    W[Quiz-draft worker: BullMQ]
    PDF[PDF reader: own thread, time and memory limit]
  end
  B -->|rewrites and summaries, called directly| G
  W -->|quiz drafts| G
  B --> PG[(PostgreSQL: users, quizzes, game phase and deadlines, answers, scores, reports)]
  SCH --> PG
  B --> R[(Redis: who is online, rate limits, Socket.IO adapter, job queue, AI allowance)]
  W --> R
  G[Groq LLM API]
```

PostgreSQL is the source of truth for every game: the phase and the next deadline are rows, so a restart or a second server picks the game up where it was. Redis holds only what can be rebuilt or may expire. The details are under **Architecture & Technical Design** below.

---

## 🎯 What It Does

Quizmat is a **Kahoot-style real-time multiplayer quiz platform** with an AI-first content pipeline. The name is *quiz* plus *kismat*, the Hindi word for luck: you need to know the answer, but in Heist mode luck decides what the chest holds. It removes the manual effort of quiz creation entirely.

| Role   | Experience |
|--------|------------|
| **Host** | Logs in → Types a topic → AI generates a full quiz in seconds → Shares a PIN → Runs the live game |
| **Player** | Opens the join page → Enters the PIN → Taps colored answer buttons in real-time on their phone |

---

## ✨ Key Features

- 🤖 **AI Quiz Generation with Review** — Generation runs as a background job (BullMQ on Redis): three attempts with exponential backoff, a time limit per attempt, one running job per host, and the page shows Queued → Generating → Draft ready or a Try again button. The worker runs inside the API by default or on its own with `npm run worker`. A draft comes from Groq, then correct the questions, options and answer key before saving. The server checks the draft's shape (1–20 questions, four non-empty options, valid answer index and settings) but cannot judge factual accuracy, so the review step is the safeguard. A failed save keeps the draft on screen.
- ✏️ **Quiz Builder** — Write a quiz by hand, or change an AI draft or a saved quiz in the same editor: add, remove (with undo), duplicate and reorder questions, set time and points for each, add a picture, or have the AI rewrite just one multiple choice question. A quiz being written survives a refresh. Whole quizzes can be duplicated. Pictures are made smaller and stripped of hidden data (such as GPS position) in the browser, then checked by content on the server.
- 🧩 **Five Question Types** — Multiple choice, true or false, choose all that apply, put in order, and type the answer (capital letters and spacing are ignored). One SQL function grades every type, so live games and homework cannot disagree. The answer key is never sent before the round closes. There is no partial credit.
- 🗂️ **Versions of Played Quizzes** — Changing the questions of a quiz that was already played keeps the old questions as a hidden version, and the old games and homework point at it. Their reports stay exactly as they were. Editing is blocked while a game of that quiz is running.
- ⚡ **Real-Time Multiplayer** — Full bidirectional WebSocket game loop via Socket.IO. All connected clients transition between game phases (lobby → countdown → question → results → leaderboard) simultaneously.
- ⏱️ **NTP-Style Clock Synchronization** — Each client sends a timestamp, the server replies with its receive and send times, and the client derives its round-trip latency and clock offset. The server sends an absolute UTC deadline (`tDeadline`) and every screen counts down to it with its own offset applied, so timers agree to within network jitter even when device clocks differ. The client timer is display only.
- 🏆 **Score Decay Algorithm** — Points awarded use the formula `Score = ⌊(1 − R_time / (2 × Q_timer)) × P_max⌋`, rewarding faster correct answers with more points (max score → half score over the question window). All scoring is calculated server-side — the client's timer is purely visual.
- 🛡️ **Server-Side Anti-Cheat** — Answer submissions are validated against a server-managed UTC deadline stored in PostgreSQL. Any answer arriving after the deadline is rejected and the player receives a `closed` receipt, so a manipulated client clock gains nothing.
- 🔄 **Graceful Reconnection** — A credentialed `rejoin_room` socket event allows a player who dropped their connection mid-game to rejoin the active room and have their score and position restored from PostgreSQL.
- 📊 **Live Answer Counter** — The host sees a real-time `[X / Y answered]` badge during every question, derived from accepted database responses broadcast over WebSockets.
- 🏁 **Early Question Termination** — The question ends immediately the moment the last registered player submits, without waiting for the countdown to expire. Players who left the game more than ten seconds ago are not waited for.
- 📜 **Historical Results** — The dashboard lists a host's recent games with one-click results, and `GET /api/game/:pin/results` returns the stored final standings (owner only) long after the session has ended. Players who joined but never played appear as explicitly unranked.
- 💡 **Answer Explanations** — Each question can carry a short explanation (up to 500 characters). The AI writes one with every question it generates, the teacher can edit or clear it in the draft review and later in the quiz editor, and players see "Why: …" on their result screen right after the round. Nothing is generated during a live game, so there is no added latency, and the explanation is sent only once the round has closed (also on a reconnect), so it never gives the answer away early. A question without one shows nothing.
- 🧭 **Class Weak-Spots Summary** — On a finished game's Questions tab, **Summarise for me** asks the AI for three short bullet points on what the class struggled with. The AI receives only each question's text and plain counts (how many answered, how many were right, how many chose each option, which option was correct), never a nickname or any player data. The summary is stored with the game and shown again for free; **Regenerate** writes a new one. One summary is written at a time per game, it has its own rate limit, and a failed attempt keeps the earlier summary.
- 📄 **Quiz from Your Own Material** — Upload a PDF or text file (at most 5 MB and 30 pages) or paste notes, and the AI writes the quiz from that text instead of general knowledge. Text is read on the server (`pdf-parse` for PDFs, in a separate thread with a time and memory limit, so a hostile file cannot stop the live games), the file type is decided by its content rather than its name, and a scanned or empty PDF, a file over the limits or a damaged file gets a clear message before any AI call. Long material is split into chunks and sampled evenly from start to end. Every question carries a **source snippet**: the model must quote a passage, and the server keeps it only if it really appears in the material (ignoring case and spacing), showing the source's own wording; otherwise the review screen warns that no source was found. The material is treated as untrusted data (it cannot close the prompt's data block or change the output format), uploads are held in memory only, and the text is removed from the Redis job as soon as the job ends.
- 🔁 **Smart Practice** — After a game or homework a student can put every question they missed on a practice list. Each one comes back after 1 day; right answers move it to 3 and then 7 days, and a third right answer means learned. A wrong answer starts it again. No account and no name: the list belongs to a random token in the browser, which the student can save as a personal link.
- 🌍 **Public Library** — A teacher can publish a quiz; anyone can search the library and read the questions, without the answers. Copying a quiz puts a complete, separate version with its answers and pictures into the teacher's own account. Quizzes are private until published and can be made private again.
- 💰 **Heist Mode** — The host can pick Heist instead of Classic in the lobby. Every right answer lets the player open one of three chests: two hold points, one lets them steal from another player. The room watches each theft live, and the leaderboard tells players who robbed them. What is inside is never sent before a chest is opened.
- 👥 **Team Mode** — In the lobby the host turns on 2–4 teams. Players are dealt out evenly (a player who joins later takes the smallest team, and joins are serialised with a database lock so teams stay balanced), and the host can move anyone. A team's score is the **average** of its members' scores, so a bigger team gets no advantage; empty teams are left out. Team standings appear beside the individual ones on the leaderboard, game-over screen, results page and in `GET /api/game/:pin/results`. Teams cannot be changed once the game starts.
- 🔥 **Streak Bonus** — From the second correct answer in a row a player earns +50, then +100, then +150 (capped), shown on their result screen after the round closes (never at answer time, which would leak correctness). The bonus is stored in the response row (`streak`, `streak_bonus`) and included in `points_awarded`, so stored results stay reproducible.
- 🚪 **Remove a Player** — The host can remove a player in the lobby (one click on the name) or during the game (from the Players list, asked once). The player is told and sent back to the join page, everything they scored is deleted with them, and the leaderboard, results and report no longer show them. Points another player stole from them in Heist mode stay with the thief. No tab of the same browser can join that game again (there are no player accounts, so another device could), and if they were the last one being waited for, the question ends at once.
- 🎫 **Daily AI Allowance** — Anyone can sign up, so each teacher may start 20 AI quizzes (topic and material together), 40 question rewrites and 20 class summaries per UTC day, and the whole site has its own daily limit (`AI_DAILY_SITE_LIMIT`, default 200) so the provider budget cannot run out. The generator shows how many quizzes are left today. Over a limit the request gets `429` with a message saying when it resets. A rewrite or summary the AI could not write is not counted, and a stored summary is shown again for free. Counting is done in Redis in one step; if Redis cannot count, the request is allowed rather than blocked.
- 🎉 **Reactions and Projector View** — Players send one of five emoji (one per second per player, limited in Redis so it holds across instances); they float up the host screen and are never stored. `/host/:pin/screen` is a read-only, large-text view of the game for a classroom screen.
- 📚 **Homework Mode** — A host assigns a quiz with a deadline (up to 90 days ahead) and shares the link `/a/<code>`. Students need no account: they enter a name and play alone, one question at a time, each timed by the **server** (a refresh keeps the place and never extends the timer; an answer after the limit scores nothing and the attempt moves on). Scoring matches live games, names are unique per assignment ignoring case (a second "Rahul" is asked to pick another name), and new attempts are refused after the deadline. The host sees a leaderboard of submissions and the same plain-count report with CSV export. A quiz cannot be edited while one of its assignments is open. The attempt token is stored hashed, and students have their own rate limits so a whole class on one school address is not blocked.
- 📊 **Post-game Report** — The results page has a **Questions** tab built from plain counts, with no statistics: per question how many answered, the percent correct, the average answer time, how often each option was chosen (as bars) and the most chosen wrong answer; per player the correct answers. `GET /api/game/:pin/report` returns the same numbers, and two buttons download the standings and the question table as CSV (nicknames that start with `=`, `+`, `-` or `@` are neutralised so a spreadsheet cannot run them as formulas).
- 🔒 **JWT Authentication** — Token-based auth for all host actions (create and edit quizzes, host games, view results). The same token is verified server-side before a socket receives host controls.
- ♿ **Accessible Game Flow** — Labelled form controls, announced phase changes, named actions and reduced-motion support. A manual keyboard and screen-reader walkthrough is still on the to-do list.
- 🔭 **Operability** — Structured JSON logs that omit nicknames, PINs and answers; liveness (`/health`) and readiness (`/ready`) endpoints; optional token-protected `/metrics` with scheduler lateness, retry and stalled-session counters.

---

## 🏗️ Architecture & Technical Design

### The Hybrid Database Pattern

The most deliberate architectural decision in this project is the **dual-database model**:

- **PostgreSQL (System of Record):** All persistent data lives here — users, quiz templates, game session records, and per-player response logs for post-game analysis.
- **Redis:** Tracks online players and socket membership. Round timing, accepted answers and final standings live in PostgreSQL.

### The Background Game Scheduler

Each session stores its phase and next deadline. The scheduler checks due sessions every 100 ms and resumes outstanding transitions after a server restart. Closing a round and publishing its final scores use the same database transaction.

### Socket Event Flow

```
HOST                    SERVER                    PLAYERS
  |                       |                          |
  |-- join_as_host ------->|                          |
  |<- reconciled ----------|                          |
  |                       |<-------- join_room -------|
  |                       |-- player_registered ----->|  (private receipt + resume token)
  |<- player_joined (broadcast)                       |
  |                       |                          |
  |-- start_game --------->|-- show_countdown ------->|   (sync_time / sync_time_response run alongside)
  |                       |-- question_start -------->|
  |<- question_start ------|                          |
  |                       |<-------- submit_answer ---|
  |<- answer_count_updated (host only)                |
  |<- reaction (host only, not stored) <-- send_reaction (rate limited)
  |-- set_teams / move_player (lobby only) --> teams_updated (broadcast)
  |-- remove_player ------>|-- removed_from_game ----->|  (that player only; player_left to the room)
  |-- close_lobby -------->|-- game_closed ----------->|  (lobby only: it is deleted and players are told)
  |                       |                          |
  |     [scheduler fires on tDeadline]               |
  |<- question_end (broadcast) --------------------->|
  |<- game_over (broadcast) ------------------------>|
```

---

## 🛠️ Tech Stack

| Layer | Technology | Reason |
|-------|------------|--------|
| **Frontend** | React 19 + TypeScript + Vite | Component-based UI for complex phase-driven game states |
| **State Management** | Zustand | Lightweight global store for real-time game state without Redux boilerplate |
| **Styling** | Tailwind CSS | Utility-first rapid prototyping with a consistent design system |
| **Real-Time** | Socket.IO (client) | Stable WebSocket connection with automatic reconnection and fallbacks |
| **Backend** | Node.js + Express + TypeScript | Non-blocking I/O, ideal for high-concurrency socket handling |
| **WebSockets** | Socket.IO (server) | Rooms, namespaces and broadcasting. The Redis Streams adapter carries broadcasts and connection-recovery state between backend instances (see Scaling) |
| **Primary DB** | PostgreSQL + `node-postgres` | Relational storage for users, quizzes, sessions, and response analytics |
| **Cache / Game State** | Redis + `ioredis` | Online presence and socket membership |
| **AI** | Groq SDK (`openai/gpt-oss-120b`) | Fast hosted inference returning JSON that the server validates before it reaches the host |
| **Auth** | JWT + `bcryptjs` | Token authentication with hashed passwords |
| **Rate Limiting** | `express-rate-limit` | 5 AI generation requests per IP per 5 minutes; failed sign-ins limited per account and per network |

---

## 📁 Project Structure

```
Real-Time_AI-Quiz_Builder/
├── backend/
│   └── src/
│       ├── controllers/
│       │   ├── auth/         # register, login, /me
│       │   ├── quiz/         # generate (Groq AI), save, edit, list (paginated), archive
│       │   └── game/         # host session, session history, historical results
│       ├── socket/
│       │   └── handlers/
│       │       ├── connection.handler.ts    # join_room, join_as_host
│       │       ├── startGame.ts             # game start + countdown trigger
│       │       ├── advanceToQuestion.ts     # question broadcast logic
│       │       ├── submitAnswer.ts          # scoring, anti-cheat, early termination
│       │       ├── endQuestion.ts           # results + leaderboard broadcast
│       │       ├── reconnect.handler.ts     # mid-game reconnection
│       │       ├── sync.handler.ts          # NTP clock sync handshake
│       │       └── disconnect.handler.ts    # presence cleanup
│       ├── services/
│       │   ├── scheduler.service.ts # 100ms background game loop with backoff and stall tracking
│       │   ├── lobbyReaper.ts      # removes lobbies that were never started
│       │   ├── logger.ts           # structured, privacy-conscious JSON logging
│       │   ├── metrics.ts          # in-process counters and timings
│       │   └── cleanup.service.ts  # Redis key purge on game over
│       ├── middleware/
│       │   ├── authMiddleware.ts   # JWT verification
│       │   └── rateLimiter.ts      # AI generation rate limiting
│       └── types/                  # Full TypeScript types for socket events & API
│
├── frontend/
│   └── src/
│       ├── pages/              # Host/Player game pages, Dashboard, QuizDetail (view + edit), PastResults
│       ├── components/
│       │   ├── host/           # LobbyView, QuestionView, ResultsView, LeaderboardView, GameOverView
│       │   ├── player/         # WaitingView, BuzzerView, ResultView
│       │   └── shared/         # TimerBar, LeaderboardRow, Podium, Confetti, PhaseAnnouncer
│       ├── hooks/
│       │   ├── useGameSocket.ts  # All socket event listeners & state updates
│       │   ├── useSyncTimer.ts   # NTP-corrected question timer
│       │   └── useCountdown.ts   # shared pre-game countdown
│       ├── store/
│       │   └── useGameStore.ts   # Zustand global game state
│       └── services/
│           └── api.ts            # Typed REST API helpers
│
└── load-tests/
    ├── load-test.js                  # lobby and full-game scenarios with pass/fail thresholds
    └── results.lobby-baseline.json   # historical lobby measurement from the previous harness
```

---

## 🚀 Running Locally

Use Node.js 22.13+ (or 24), npm and Docker Compose. From the repository root:

```bash
cd backend
cp .env.example .env
```

Set a random `JWT_SECRET` (generate one with `openssl rand -hex 32`), a local database password, and your Groq API key for AI generation. Set `REDIS_PASSWORD` too; Compose refuses to start Redis without it. Compose publishes PostgreSQL on port 5433 and Redis on 6379, both bound to `127.0.0.1` only. For a hosted frontend set `FRONTEND_ORIGIN` to its exact origin; multiple origins can be comma-separated.

```bash
docker compose up -d --wait
npm ci
npm run build
npm start
```

Startup applies pending SQL migrations. To run them as a separate release step, use `npm run db:migrate` after building. Deploy `dist/`, the package files, and production dependencies. Add future SQL migrations as numbered files in `src/db/migrations/`. For backend development, run `npm run dev` after the first migration.

In a second terminal, from the repository root:

```bash
cd frontend
cp .env.example .env
npm ci
npm run dev
```

Open `http://localhost:5173`, choose **Create a teacher account**, generate a draft, review the questions, then save and host the quiz. Players join at `/play`.

### Everything in Docker

`cp .env.example .env`, set the values, then `docker compose up -d --build --wait` and open `http://localhost:8080`: PostgreSQL, Redis, a migration job, the backend and an nginx serving the frontend start together. [DEPLOY-AWS.md](./DEPLOY-AWS.md) is a step-by-step guide to a public server with HTTPS, daily backups and updates without stopping a game. See [DEPLOY.md](./DEPLOY.md) for every environment variable, health and readiness probes, metrics scraping and scaling notes.

### Operating notes

- **Health endpoints.** `GET /health` is liveness (the process is serving HTTP). `GET /ready` is readiness: it returns `503` unless both PostgreSQL and Redis answer within two seconds. Route traffic on `/ready` and restart on `/health`. The server refuses to boot without a reachable database and Redis, and with a missing `JWT_SECRET` (at least 32 characters when `NODE_ENV=production`).
- **Several instances are supported.** Set a distinct `INSTANCE_ID` per process (shown in logs and in `GET /health`); everything else is shared through PostgreSQL and Redis. See **Scaling** below. Redis must be reachable by every instance, since broadcasts, connection recovery and rate-limit counters all use it. Set `RATE_LIMIT_STORE=memory` only for a single process in development.
- **Shutdown.** `SIGTERM` and `SIGINT` stop the scheduler after its current transition, close sockets, then release PostgreSQL and Redis connections. A forced exit follows after ten seconds.
- **Logs and metrics.** Logs are one JSON object per line with numeric correlation IDs (`sessionId`, `questionIndex`) and never nicknames, PINs, resume tokens or answers; set `LOG_LEVEL` to `debug`, `info` (default), `warn` or `error`. Set `METRICS_TOKEN` to enable `GET /metrics`; watch `scheduler.stalled_sessions`, `scheduler.transition_failures`, `scheduler.transition_retries` and the `scheduler.lateness_ms` timing. A session that keeps failing logs `transition_failed` at doubling attempts and `transition_stalled` after about five seconds.
- **Housekeeping.** A lobby the host cancels is deleted at once and its players are told; one that was simply left is removed after 12 hours. A game cannot start with nobody in it (checked on the server, not only by the disabled button). Redis presence keys expire after 24 hours.
- **Rate limits.** Only *failed* sign-ins count (10 per account and 100 per network per 15 minutes), so a classroom sharing one address can sign in and refresh freely. Other API routes allow 300 requests per 15 minutes per address; asking whether a generated quiz is ready has its own, larger budget. AI work also has a daily allowance per account and for the whole site (see **Daily AI Allowance**).


---

## 📡 API Reference

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `POST` | `/api/auth/register` | ❌ | Create account |
| `POST` | `/api/auth/login` | ❌ | Login, returns JWT |
| `GET` | `/api/auth/me` | ✅ JWT | Get current user |
| `GET` | `/api/quizzes?limit=&cursor=` | ✅ JWT | List host's quizzes, newest first, paginated |
| `POST` | `/api/quizzes/generate-from-material` | ✅ JWT | Queue a draft written from an uploaded PDF/text file or pasted text (`multipart/form-data`: `file` or `text`, `difficulty`, `numQuestions`); `202 {jobId}`, `413` over 5 MB, `422` for unusable material (scanned PDF, over 30 pages, too short or long), same queue and rate limit as `/generate` |
| `POST` | `/api/quizzes/generate` | ✅ JWT | Queue an AI quiz draft; returns `202 {jobId}` (`409` with the running job's id if the same request is already running; a different request replaces it) |
| `GET` | `/api/usage` | ✅ JWT | Today's AI allowance: `{ quiz, rewrite, summary }`, each `{ used, limit }`. AI routes answer `429` once a limit is reached |
| `GET` | `/api/jobs/:id` | ✅ JWT | Job status `queued`, `running`, `done` (with the draft) or `failed`; owner only, kept for one hour |
| `POST` | `/api/quizzes` | ✅ JWT | Save quiz to database |
| `GET` | `/api/quizzes/:id` | ✅ JWT | Read a quiz with its questions |
| `PUT` | `/api/quizzes/:id` | ✅ JWT | Replace a quiz's title, topic, difficulty and questions (not during a running game); played games keep the old version |
| `POST` | `/api/quizzes/:id/duplicate` | ✅ JWT | Copy a quiz |
| `PUT` | `/api/quizzes/:id/publication` | ✅ JWT | Publish a quiz in the library, or make it private (`{ "published": true }`) |
| `GET` | `/api/library?q=&difficulty=&limit=&cursor=` | ❌ | Search published quizzes, paginated |
| `GET` | `/api/library/:id` | ❌ | One published quiz, without answers |
| `POST` | `/api/library/:id/copy` | ✅ JWT | Copy a published quiz into your own |
| `POST` | `/api/quizzes/regenerate-question` | ✅ JWT | AI replacement for one multiple choice question; nothing is saved |
| `POST` | `/api/images` | ✅ JWT | Upload a question picture (PNG, JPEG or WebP, at most 2 MB); returns its id |
| `GET` | `/api/images/:id` | ❌ | Read a question picture |
| `DELETE`| `/api/quizzes/:id` | ✅ JWT | Archive a quiz (played games keep their history) |
| `POST` | `/api/game/host` | ✅ JWT | Create game session, get PIN |
| `GET` | `/api/game/sessions?limit=&cursor=&quizId=` | ✅ JWT | The host's started games, newest first |
| `GET` | `/api/game/:pin/results` | ✅ JWT | Fetch historical game results (owner only) |
| `POST` | `/api/assignments` | ✅ JWT | Assign a quiz as homework with a deadline; returns the share code |
| `GET` | `/api/assignments` | ✅ JWT | The host's assignments |
| `GET` | `/api/assignments/:id/submissions` | ✅ JWT | Ranked submissions of an assignment (owner only) |
| `GET` | `/api/assignments/:id/report` | ✅ JWT | Plain-count report of an assignment (owner only) |
| `GET` | `/api/a/:code` | — | Public: title, deadline and whether it is still open |
| `POST` | `/api/a/:code/start` | — | Public: start an attempt with a name; returns the attempt token |
| `GET` | `/api/a/:code/attempt` | attempt token | Current state; how a refresh resumes |
| `POST` | `/api/a/:code/answer` | attempt token | Answer the current question |
| `GET` | `/api/game/:pin/report` | ✅ JWT | Plain-count report of a finished game: per question and per player, plus the stored AI summary if there is one (owner only) |
| `POST` | `/api/game/:pin/summary` | ✅ JWT | AI weak-spots summary of a finished game from counts only: three bullets, cached (`{ "regenerate": true }` writes a new one); `409` if one is being written, `422` if nobody answered, `502` if the AI failed (owner only) |
| `POST` | `/api/practice` | — | Public: put the mistakes of a finished game or homework on a practice list; returns the list's token |
| `GET` | `/api/practice?day=` | practice token | What is due on the student's date, and the next question without its answer |
| `POST` | `/api/practice/answer` | practice token | Answer a question that is due |
| `DELETE` | `/api/practice` | practice token | Delete the list |
| `GET` | `/health`, `/ready` | ❌ | Liveness and dependency readiness |
| `GET` | `/metrics`, `/metrics/prometheus` | Bearer `METRICS_TOKEN` | Operational counters as JSON or Prometheus text. Disabled unless the token is set |
| `GET` | `/api/docs` | ❌ | Interactive API documentation (OpenAPI 3, `backend/openapi.yaml`). A test fails if a route and the spec disagree |

---

## 🧠 Engineering Challenges Solved

**1. The Clock Synchronization Problem**
In a multiplayer game, every player's device has a different clock. A naive timer that just counts down from 30 locally would allow players with slow clocks to submit answers after the server's deadline. The solution is an NTP-style handshake: the server records `t1` (when the sync request arrived) and `t2` (when it replied), the client calculates round-trip latency, and from there computes a precise `clockOffset`. The server then sends absolute UTC timestamps, and the client adjusts its local display timer accordingly.

**2. Race Conditions in Concurrent Answer Submissions**
Each accepted answer has a unique participant/question key. A shared database lock lets players submit concurrently while ensuring the closing transaction sees every accepted answer before ranking players.

**3. Many Thefts from One Player at Once**
In Heist mode ten players can rob the same person in the same instant. Three rules keep the scores right. A theft is one database row holding thief, victim and amount, and scores are always calculated from such rows, so points can move but never appear or vanish. A theft locks the victim's row and reads the balance only afterwards, in a separate statement: in PostgreSQL's default isolation level a balance read in the locking statement would still be the old one, and the victim could go below zero. And the end of the phase waits for thefts already under way, so the stored final score always includes them. Each rule has a test with real parallel requests, and removing the victim lock or the phase lock makes its test fail.

**4. A Search That Stays Fast and Pages That Do Not Shift**
The library is searched with a PostgreSQL full-text index that covers only published quizzes. The obvious version missed real titles: PostgreSQL reads "Node.js" as one host name and "1914-1918" as 1914 and minus 1918, so searching "js" or "1918" found nothing. One SQL function now prepares the text for both the index and the query. Each page continues after the last quiz seen (title match, publish time, id) rather than at a row number, so a quiz published while someone is scrolling cannot repeat or hide another. Tests publish quizzes between pages, include equal publish times, and check with `EXPLAIN` on 20,000 rows that browsing and searching use their indexes.

**5. Host Dropout Resilience**
The entire question timer and game advancement logic runs server-side in a background scheduler, not inside the host's socket connection handler. If the host closes their browser mid-game, the timer fires, scores are computed, and all players advance to the results screen automatically.

---

## 📈 Scaling

More than one backend process can serve the same games at the same time.

- **Broadcasts and reconnects.** Socket.IO uses the Redis Streams adapter, so an event emitted on one instance reaches players connected to another, and a player who drops can resume on a different instance within 30 seconds (the adapter stores recovery state in Redis). If recovery is not possible, the client rejoins with its resume token.
- **One scheduler decision per due game.** Every instance runs the scheduler. A due game is claimed with a short lease (`claimed_by`, `claim_until`, 5 s, `SCHEDULER_LEASE_MS`) taken with `FOR UPDATE SKIP LOCKED`, so two instances never work on the same game at once. The lease only avoids duplicate work: closing a round and starting a question are conditional updates, so a takeover after a crash or a slow transition cannot apply a step twice. A lease is released as soon as its step finishes, and a crashed instance's lease simply expires.
- **Shared rate limits.** Login, registration, quiz-generation and global limits count in Redis, so adding instances does not multiply them. If Redis is down they let requests through instead of failing them, and `/ready` reports the outage.
- **No sticky sessions.** Clients use WebSocket only, so nginx just balances connections (`deploy/scale/nginx.conf`).

Try it locally (needs Docker):

```bash
cp deploy/scale/.env.example deploy/scale/.env      # then replace every value
docker compose -f deploy/scale/docker-compose.yml --env-file deploy/scale/.env up -d --build --wait
eval "$(TARGET_URL=http://localhost:8080 node load-tests/seed.js)"     # throwaway host + quiz
TARGET_URL=http://localhost:8080 SCENARIO=game MAX_USERS=40 node load-tests/load-test.js
ENV_FILE=deploy/scale/.env deploy/scale/chaos.sh backend2 40            # kill an instance mid-question
```

**Measured (2026-12-17, one laptop, 2 backends + nginx + PostgreSQL + Redis in Docker; a smoke test, not a capacity figure):**

| Run | Result |
|---|---|
| 40-bot, 3-question game through nginx | 40/40 joined (20 per instance), 120/120 answers accepted, 40/40 saw `game_over`, final standings equal the stored results; join p95 35 ms, answer p95 107 ms |
| 3 more small games | Scheduler work split across both instances, and the totals were exact: 4 games gave 4 countdown, 11 results and 4 final transitions in total, none repeated |
| Kill one backend while the first question is open, 6 runs (3 kills of each instance) | In every run the 20 players on the dead instance all resumed on the other one, 120/120 answers were accepted, 40/40 bots saw `game_over`, and standings matched the stored results. In the 4 runs that recorded it, the host was always on backend-1, so the 2 runs that killed backend-1 also had the host reconnect and re-enter its rooms |

Known limits: the host was never on backend-2 in these runs, so that case is covered by the code path (the host re-joins on every connection) but not measured. After a hard kill, the Redis presence list keeps entries for the dead instance's players until they rejoin, so the host's online roster can look stale for a moment (scores and results are not affected). Rate-limit and recovery state live in one Redis, so Redis is still a single point of failure; the next step would be a managed or replicated Redis.

---

## 🔬 Load Testing

A Node.js harness in [`load-tests/`](./load-tests/) simulates players over the real Socket.IO protocol. It has a **lobby** scenario (many bots join and hold) and a **full-game** scenario (join, start, answer every question, finish). Join receipts are unique per bot, every failure is counted by reason, and the run exits non-zero when a threshold is missed.

Smoke-scale verification on one machine (40-bot lobby, 25-bot three-question game): every join acknowledged, 75/75 answers accepted, every bot saw `game_over`, join p95 under 50 ms and answer p95 under 85 ms. These runs validate the harness, not capacity. The October 2026 "500 concurrent" figure came from the previous harness, which overcounted, so it is kept only as a historical lobby measurement (`load-tests/results.lobby-baseline.json`). Rerun at your target size before quoting a number.

---

## ✅ Quality Gates

GitHub Actions (`.github/workflows/ci.yml`) runs on every push to `main` and every pull request:

- **Backend:** build, then the full test suite against real PostgreSQL 16 and Redis 7 service containers, then the compiled migration twice against an empty database.
- **Frontend:** ESLint, unit tests (Vitest) and the production build.
- **End-to-end:** a real browser plays a full game, a host and two players, a homework attempt with a refresh and a duplicate name, and a live game with teams, a streak bonus, a reaction and the projector view, a heist with three players, a quiz published, found, copied by a second teacher and made private again, homework mistakes that come back the next day and open on a second device, an explanation shown after a round, an editor change to explanations, a faked weak-spots summary and Regenerate, a quiz with all five question types built by hand, played live and as homework and then edited, and a quiz made from pasted notes with its source snippets and the real refusals for a scanned PDF and a big file, against the real backend, PostgreSQL and Redis, and checks that what players saw equals the stored results and the report counts (`e2e/`, run locally with `bash e2e/run-local.sh`; only the AI endpoints are faked).
- **Deployment:** the Docker images and the AWS setup start with HTTPS, a browser plays a full game on them, and a backup is restored after the data was deleted.

Run the same checks locally with `npm test` in each package. Backend integration tests need `QUIZ_TEST_DATABASE_URL` (and `QUIZ_TEST_REDIS_PORT` for the Redis test) pointing at disposable services; without them those tests are skipped and say so.

---

## 📄 License

MIT — feel free to use this project as a reference or build on top of it.
