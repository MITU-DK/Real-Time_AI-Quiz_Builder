# ⚡ QuizArena — Real-Time AI-Powered Quiz Platform

> A production-grade, full-stack multiplayer quiz application. Hosts generate complete quiz decks from any topic using AI in under 3 seconds, then run live game sessions where players compete in real-time from their own devices.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.x-010101?logo=socket.io)](https://socket.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)](https://redis.io/)

**🔗 [Live App](https://real-time-ai-quiz-builder.vercel.app/)** · **▶️ [Watch Demo](https://youtu.be/YTDhTV0_4sA)**

[![QuizArena Demo](https://img.youtube.com/vi/YTDhTV0_4sA/maxresdefault.jpg)](https://youtu.be/YTDhTV0_4sA)

---

## 🎯 What It Does

QuizArena is a **Kahoot-style real-time multiplayer quiz platform** with an AI-first content pipeline. It removes the manual effort of quiz creation entirely.

| Role   | Experience |
|--------|------------|
| **Host** | Logs in → Types a topic → AI generates a full quiz in seconds → Shares a PIN → Runs the live game |
| **Player** | Opens the join page → Enters the PIN → Taps colored answer buttons in real-time on their phone |

---

## ✨ Key Features

- 🤖 **AI Quiz Generation** — Generate a draft with Groq, then edit the questions, options and answer key before saving. The server validates the draft and supports 1–20 questions.
- ⚡ **Real-Time Multiplayer** — Full bidirectional WebSocket game loop via Socket.IO. All connected clients transition between game phases (lobby → countdown → question → results → leaderboard) simultaneously.
- ⏱️ **NTP-Style Clock Synchronization** — Server performs a 3-way NTP handshake with each client on join to calculate network latency and clock offset. The server sends an absolute UTC deadline (`tDeadline`) so every player's visible timer is perfectly synchronized, regardless of their network conditions.
- 🏆 **Score Decay Algorithm** — Points awarded use the formula `Score = ⌊(1 − R_time / (2 × Q_timer)) × P_max⌋`, rewarding faster correct answers with more points (max score → half score over the question window). All scoring is calculated server-side — the client's timer is purely visual.
- 🛡️ **Server-Side Anti-Cheat** — Answer submissions are validated against a server-managed UTC deadline stored in PostgreSQL. Any answer arriving after `tDeadline` is silently rejected, making client-side timer manipulation impossible.
- 🔄 **Graceful Reconnection** — A credentialed `rejoin_room` socket event allows a player who dropped their connection mid-game to rejoin the active room and have their score and position restored from PostgreSQL.
- 📊 **Live Answer Counter** — The host sees a real-time `[X / Y answered]` badge during every question, derived from accepted database responses broadcast over WebSockets.
- 🏁 **Early Question Termination** — The question ends immediately the moment the last registered player submits, without waiting for the countdown to expire.
- 📜 **Historical Results** — A dedicated REST endpoint (`GET /api/game/:pin/results`) lets hosts look up the final leaderboard of any past game long after the WebSocket session has ended.
- 🔒 **JWT Authentication** — Stateless token-based auth for all host actions (create quiz, host game, view results).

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
  |<- reconciled ------|                          |
  |                       |<-------- join_room -------|
  |<- player_joined (broadcast)                       |
  |                       |                          |
  |-- start_game --------->|-- show_countdown ------->|
  |                       |-- question_start -------->|
  |<- question_start ------|                          |
  |                       |<-------- submit_answer ---|
  |<- answer_count_updated (broadcast)                |
  |                       |                          |
  |     [scheduler fires on tDeadline]               |
  |<- question_end (broadcast) --------------------->|
  |<- game_over (broadcast) ------------------------>|
```

---

## 🛠️ Tech Stack

| Layer | Technology | Reason |
|-------|------------|--------|
| **Frontend** | React 18 + TypeScript + Vite | Component-based UI for complex phase-driven game states |
| **State Management** | Zustand | Lightweight global store for real-time game state without Redux boilerplate |
| **Styling** | Tailwind CSS | Utility-first rapid prototyping with a consistent design system |
| **Real-Time** | Socket.IO (client) | Stable WebSocket connection with automatic reconnection and fallbacks |
| **Backend** | Node.js + Express + TypeScript | Non-blocking I/O, ideal for high-concurrency socket handling |
| **WebSockets** | Socket.IO (server) | Manages rooms, namespaces, and broadcasting with Redis adapter support |
| **Primary DB** | PostgreSQL + `node-postgres` | Relational storage for users, quizzes, sessions, and response analytics |
| **Cache / Game State** | Redis + `ioredis` | Online presence and socket membership |
| **AI** | Groq SDK (`openai/gpt-oss-120b`) | Hardware-accelerated LPU inference for near-instant structured JSON output |
| **Auth** | JWT + `bcrypt` | Stateless authentication with hashed passwords |
| **Rate Limiting** | `express-rate-limit` | 5 AI generation requests per IP per 5-minute window |

---

## 📁 Project Structure

```
Real-Time_AI-Quiz_Builder/
├── backend/
│   └── src/
│       ├── controllers/
│       │   ├── auth/         # register, login, /me
│       │   ├── quiz/         # generate (Groq AI), save, list, delete
│       │   └── game/         # host session, historical results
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
│       │   ├── scheduler.ts        # 100ms background game loop
│       │   └── cleanup.service.ts  # Redis key purge on game over
│       ├── middleware/
│       │   ├── authMiddleware.ts   # JWT verification
│       │   └── rateLimiter.ts      # AI generation rate limiting
│       └── types/                  # Full TypeScript types for socket events & API
│
├── frontend/
│   └── src/
│       ├── pages/              # HostGamePage, PlayerGamePage, DashboardPage, PastResultsPage
│       ├── components/
│       │   ├── host/           # LobbyView, QuestionView, ResultsView, LeaderboardView, GameOverView
│       │   ├── player/         # WaitingView, BuzzerView, ResultView
│       │   └── shared/         # TimerBar, LeaderboardRow
│       ├── hooks/
│       │   ├── useGameSocket.ts  # All socket event listeners & state updates
│       │   └── useSyncTimer.ts   # NTP-corrected countdown timer
│       ├── store/
│       │   └── useGameStore.ts   # Zustand global game state
│       └── services/
│           └── api.ts            # Typed REST API helpers
│
└── load-tests/
    ├── load-test.js   # Custom Node.js WebSocket load test harness
    └── results.json   # Verified test results (500 users, 100% success, 36ms p50)
```

---

## 🚀 Running Locally

Use Node.js 22.13+ (or 24), npm and Docker Compose. From the repository root:

```bash
cd backend
cp .env.example .env
```

Set a random `JWT_SECRET` (generate one with `openssl rand -hex 32`), a local database password, and your Groq API key for AI generation. Compose publishes PostgreSQL on port 5433 and Redis on 6379. For a hosted frontend set `FRONTEND_ORIGIN` to its exact origin; multiple origins can be comma-separated.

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

Open `http://localhost:5173`, register a host, generate a draft, review the questions, then save and host the quiz. Players join at `/play`.


---

## 📡 API Reference

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `POST` | `/api/auth/register` | ❌ | Create account |
| `POST` | `/api/auth/login` | ❌ | Login, returns JWT |
| `GET` | `/api/auth/me` | ✅ JWT | Get current user |
| `GET` | `/api/quizzes` | ✅ JWT | List host's quizzes |
| `POST` | `/api/quizzes/generate` | ✅ JWT | AI-generate a quiz draft |
| `POST` | `/api/quizzes` | ✅ JWT | Save quiz to database |
| `DELETE`| `/api/quizzes/:id` | ✅ JWT | Delete a quiz |
| `POST` | `/api/game/host` | ✅ JWT | Create game session, get PIN |
| `GET` | `/api/game/:pin/results` | ✅ JWT | Fetch historical game results |

---

## 🧠 Engineering Challenges Solved

**1. The Clock Synchronization Problem**
In a multiplayer game, every player's device has a different clock. A naive timer that just counts down from 30 locally would allow players with slow clocks to submit answers after the server's deadline. The solution is an NTP-style handshake: the server records `t1` (when the sync request arrived) and `t2` (when it replied), the client calculates round-trip latency, and from there computes a precise `clockOffset`. The server then sends absolute UTC timestamps, and the client adjusts its local display timer accordingly.

**2. Race Conditions in Concurrent Answer Submissions**
Each accepted answer has a unique participant/question key. A shared database lock lets players submit concurrently while ensuring the closing transaction sees every accepted answer before ranking players.

**3. Host Dropout Resilience**
The entire question timer and game advancement logic runs server-side in a background scheduler, not inside the host's socket connection handler. If the host closes their browser mid-game, the timer fires, scores are computed, and all players advance to the results screen automatically.

---

## 🔬 Load Testing

A custom Node.js harness in [`load-tests/`](./load-tests/) stress-tests the WebSocket layer by simulating 500 concurrent players joining a lobby.

**Verified results on a single local Node.js process:**

| Metric | Result |
|--------|--------|
| Peak concurrent connections | **500** |
| Successfully joined lobby | **500 / 500** |
| Errors | **0** |
| Success rate | **100%** |
| Latency p50 | **36ms** |
| Latency p95 | **97ms** |
| Latency p99 | **118ms** |

See [`load-tests/README.md`](./load-tests/README.md) for setup and usage instructions.

---

## 📄 License

MIT — feel free to use this project as a reference or build on top of it.
