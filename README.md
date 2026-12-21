# Quizmat: real-time AI quiz platform

A teacher creates a quiz by hand, from a topic or from their own notes with AI, and runs it live. Players join from their phones with a PIN. The same quiz can also be given as homework.

**Live: [quizmat.duckdns.org](https://quizmat.duckdns.org)** · **API docs: [quizmat.duckdns.org/api/docs](https://quizmat.duckdns.org/api/docs)**

[![CI](https://github.com/MITU-DK/Real-Time_AI-Quiz_Builder/actions/workflows/ci.yml/badge.svg)](https://github.com/MITU-DK/Real-Time_AI-Quiz_Builder/actions/workflows/ci.yml)

![A teacher asks the AI for a quiz on the solar system, reviews it, opens a game, and three players play it; the right side is one player's phone](docs/media/demo.gif)

*Recorded on a laptop: the teacher's screen on the left, one player's phone on the right. The AI writes the quiz live. Played at 1.2× speed.*

**Built with:** Node.js, Express, TypeScript, Socket.IO, PostgreSQL, Redis, BullMQ, React 19, Zustand, Tailwind CSS, Groq (`openai/gpt-oss-120b`), Docker, Caddy, AWS EC2, GitHub Actions.

## Measured results

| What | Result |
|---|---|
| 2,000 simulated players in one game, one server | 6,000/6,000 answers saved, answer p95 under 20 ms |
| Data sent to 1,000 players in a three-question game, before and after the fix below | About 400 MB, now under 4 MB |
| 30 games at once on two servers, 900 simulated players | 2,700/2,700 answers saved, every game step ran exactly once |
| One of two servers killed in the middle of a question, 3 runs with 200 players | All 212 disconnected players resumed, no answers lost |
| Automated tests | 345: 233 backend, 92 frontend, 20 in a real browser |

The load tests ran on a laptop with the server, PostgreSQL and Redis limited to 2 CPU cores, so they do not include internet delay. The method and the limits are under [Load testing](#load-testing).

## Features

**Making a quiz**
- **AI drafts:** from a topic, or from a PDF, text file or pasted notes. Each question made from notes shows the passage it came from, and the server checks that the passage really is in the material.
- **Review before saving:** the teacher can edit every question or have the AI rewrite one. The server checks a draft's structure but cannot check its facts, so this step matters.
- **Five question types:** multiple choice, true or false, choose all that apply, put in order, and type the answer. Questions can have pictures and explanations.
- **Public library:** teachers can publish quizzes, search them and copy them into their own account.

**Playing**
- **Live games:** a lobby with a PIN, a shared countdown, faster answers earn more points, streak bonuses, emoji reactions and a projector view.
- **Team mode:** two to four balanced teams, ranked by average score.
- **Heist mode:** right answers open chests that hold points or let a player steal from someone else.
- **Reconnecting:** a player who loses the connection comes back with their score. If the teacher's browser closes, the game carries on.

**After the game**
- **Homework:** a share link with a deadline. Students need no account, and the server keeps the time.
- **Reports:** results per question and per player, CSV export, and a short AI summary of what the class found hard. Only counts are sent to the AI, never names.
- **Smart practice:** missed questions come back after 1, 3 and 7 days.

## Architecture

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

PostgreSQL is the source of truth for every game. The current phase and its deadline are stored in a row, so a restarted server or a second one can continue the game. Redis holds what can be rebuilt or may expire: who is online, rate limits, the job queue and Socket.IO messages between servers.

One round works like this:

1. The scheduler moves the game to the next question and sends it to everyone with an absolute deadline.
2. A player's answer is graded, scored and stored by one SQL statement that uses the database clock.
3. The round closes when the deadline passes or when everyone has answered.
4. Closing the round and calculating the standings happen in one transaction. Only then is the right answer sent out.

## Engineering problems

**A full class in one game.** Before this was fixed, only 438 to 897 of 1,000 simulated players got into a game, measured over six runs. There were four causes:

- *Everyone was sent everything.* Each player received every other player's name and score, so the traffic grew with the square of the class. Now the host screen gets the full list, and a player gets the top five and their own place.
- *One disk write per answer.* Answers that arrive during a write now go into the database together in the next one. The time an answer waits is not counted against the player's score.
- *One count per answer.* The check for "has everyone answered?" is now shared by all the answers that arrive while it runs.
- *A 2 ms query that took up to 2.6 s.* Once a few games were stored, PostgreSQL's JIT compiler started compiling the query behind the game page for every player. It is now off for the app's connections.

**Answers arriving while a round closes.** Each answer takes a shared lock on the game row and closing the round takes an exclusive one. Players can therefore answer in parallel, and the final ranking still includes every accepted answer. A unique key stops the same player from answering twice.

**Two servers and one game.** Every server runs the scheduler. A game that is due is claimed with `FOR UPDATE SKIP LOCKED` and a 5-second lease, so two servers do not work on it together. If a server dies, its lease expires. Each step is also a conditional update, so a late server cannot apply it twice.

**Many thefts from one player.** In Heist mode several players can rob the same person at the same moment. A theft locks the victim's row first and reads the balance in a separate statement. In PostgreSQL's default isolation level, reading it in the locking statement could return the old balance and take the victim below zero. Tests cover this with real parallel requests.

**Phones with wrong clocks.** Each client estimates its offset from the server's clock in the same way as NTP, so timers agree between devices. The timer is only for display. The server decides whether an answer was in time.

**Slow or failing AI.** Drafts run as BullMQ jobs with three attempts, exponential backoff and a time limit for each attempt, so they never hold up a request. Uploaded material is treated as untrusted data, and PDFs are read in a separate thread with time and memory limits. Daily allowances per teacher and for the whole site protect the AI budget.

**Search that finds real titles.** PostgreSQL reads "Node.js" as a host name, so a search for "js" finds nothing. One SQL function now prepares the text for both the index and the query. Pages continue from the last quiz seen, so a newly published quiz does not shift the results.

## Scaling

Several backend servers can serve the same games. The Redis Streams adapter carries Socket.IO messages between them, and a dropped player can resume on another server. Rate limits are counted in Redis, and sticky sessions are not needed.

To try two servers behind nginx and kill one during a game:

```bash
cp deploy/scale/.env.example deploy/scale/.env      # then replace every value
docker compose -f deploy/scale/docker-compose.yml --env-file deploy/scale/.env up -d --build --wait
ENV_FILE=deploy/scale/.env deploy/scale/chaos.sh backend2 40
```

The live site runs on one server. PostgreSQL and Redis are still single points of failure, so the next step would be managed or replicated versions of both.

## Load testing

Measured on 21 December 2026 on an Intel i7-12700H laptop. The server, PostgreSQL 16 and Redis 7 shared 2 CPU cores, and the simulated players ran on the other cores. Players used the real Socket.IO protocol and the same steps as the app: join, open the game page on a new connection, and answer three questions. After every game, the scores and the rank each player saw matched the database.

| Players in one game | How they answered | Runs | Answers saved | Answer p95 |
|---|---|---|---|---|
| 1,000 | Within 5 seconds | 4 | 3,000/3,000 each | 10 to 15 ms |
| 1,000 | All at the same instant | 4 | 3,000/3,000 each | 181 to 369 ms |
| 1,500 | Within 5 seconds | 2 | 4,500/4,500 each | 10 ms |
| 1,500 | All at the same instant | 1 | 4,500/4,500 | 241 ms |
| 2,000 | Within 5 seconds | 2 | 6,000/6,000 each | 11 ms |
| 2,000 | All at the same instant | 1 | 6,000/6,000 | 368 ms |

Every player got into the game in every run. More than 2,000 players in one game was not tested.

To repeat this, use the [load test script](./load-tests/). It makes every player answer at the same instant unless you set `ANSWER_SPREAD_MS=5000`, which was used for the "within 5 seconds" rows.

## Run it locally

Everything in Docker:

```bash
cp .env.example .env        # then replace every value
docker compose up -d --build --wait
```

Open `http://localhost:8080`. A Groq API key is needed only for the AI features.

For development, use Node.js 22.13 or newer. Copy `backend/.env.example` to `backend/.env` and set the passwords and `JWT_SECRET`. Then:

```bash
cd backend
docker compose up -d --wait      # PostgreSQL and Redis
npm ci
npm run build && npm run db:migrate
npm run dev
```

In a second terminal:

```bash
cd frontend
cp .env.example .env
npm ci
npm run dev                      # http://localhost:5173
```

[DEPLOY.md](./DEPLOY.md) lists every environment variable, the health checks and the metrics. [DEPLOY-AWS.md](./DEPLOY-AWS.md) is a step-by-step guide to a public server with HTTPS and daily backups.

## Tests and CI

GitHub Actions runs these on every pull request and every push to `main`:

- **Backend:** build and tests against real PostgreSQL and Redis, including parallel requests and two servers.
- **Frontend:** lint, unit tests and production build.
- **Browser:** Playwright plays full games, homework, Heist mode and practice against the real backend. Only the AI answers are faked.
- **Deployment:** the Docker images start with HTTPS on x86 and Arm, a browser plays a game on them, and a backup is restored.

To run them locally, use `npm test` in `backend` or `frontend`, and `bash e2e/run-local.sh` for the browser tests. Backend tests that need a database are skipped unless `QUIZ_TEST_DATABASE_URL` and `QUIZ_TEST_REDIS_PORT` point to disposable services.

## Repository

| Folder | Contents |
|---|---|
| `backend/src/socket` | Live game events: join, answer, close a round, Heist, reconnect |
| `backend/src/services` | Scheduler, AI jobs, material reading, standings, practice, metrics |
| `backend/src/db/migrations` | Numbered SQL migrations |
| `frontend/src` | React pages, components, hooks and the game store |
| `e2e`, `load-tests` | Browser tests and the load test script |
| `deploy` | AWS setup, backup and restore scripts, and the two-server setup |

The full API reference is at [`/api/docs`](https://quizmat.duckdns.org/api/docs), from [`backend/openapi.yaml`](./backend/openapi.yaml). A test fails if a route and the reference disagree.

## License

[MIT](./LICENSE)
