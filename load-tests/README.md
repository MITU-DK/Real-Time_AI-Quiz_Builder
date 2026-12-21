# Quizmat — Load Tests

`load-test.js` drives the Socket.IO `/game` namespace with virtual players and **exits non-zero when a threshold is violated**, so it can gate a pipeline.

## Scenarios

| `SCENARIO` | What it does | Required env |
|---|---|---|
| `lobby` (default) | Ramps up `MAX_USERS` bots that join an existing lobby and hold their connections | `TEST_PIN` |
| `game` | Creates a game over REST, joins the bots, starts it as the host and has every bot answer every question until `game_over` | `QUIZ_ID` and `HOST_TOKEN` (or `HOST_EMAIL` + `HOST_PASSWORD`) |

```bash
# Lobby flood
TEST_PIN=123456 MAX_USERS=500 RAMP_SECS=30 HOLD_SECS=30 node load-tests/load-test.js

# Full game: join, start, answer every question, finish
SCENARIO=game HOST_TOKEN=<jwt> QUIZ_ID=1 MAX_USERS=100 node load-tests/load-test.js
```

By default every bot answers in the same instant, which is the worst case. `ANSWER_SPREAD_MS=5000` makes each bot answer at a random moment within 5 seconds, like people do. Keep it below the quiz's time limit (`seed.js` uses 10 seconds).

Optional: `TARGET_URL`, `JOIN_TIMEOUT_MS`, `GAME_TIMEOUT_SECS`, `MIN_SUCCESS_RATE` (default 99), `MAX_P95_MS` (default 1500).

No host account yet? `eval "$(TARGET_URL=http://localhost:3001 node load-tests/seed.js)"` registers a throwaway host and a 3-question quiz on a **local or test** server and exports `HOST_TOKEN` and `QUIZ_ID`.

### Surviving a lost backend instance (chaos)

```bash
SCENARIO=game CHAOS_CMD="docker compose -f deploy/scale/docker-compose.yml kill backend2" \
  TARGET_URL=http://localhost:8080 HOST_TOKEN=<jwt> QUIZ_ID=1 MAX_USERS=40 node load-tests/load-test.js
```

`CHAOS_CMD` is run once, when the host first sees `question_start`. `RECONNECT=1` turns on reconnecting bots without a chaos command. With either, bots and the host reconnect and resume their session (`rejoin_room`, `join_as_host`), and a bot answers again from the resumed snapshot if it missed the question. The run then also requires that `chaosDisconnects` equals `reconnected`, that every joined bot saw `game_over`, and that what each bot saw at the end (the top five, its own score and its rank) equals the results stored by the server (`standingsMatch`, printed under `detail.standings`). Every game run, chaos or not, makes the standings comparison.

## What is counted

| Counter | Meaning |
|---|---|
| `attempted` | bots launched |
| `connected` | sockets that ever connected (cumulative) |
| `live` / `peak` | sockets connected now / the most at once. `live` falls on disconnect |
| `joined` | bots whose own join was acknowledged by the private `player_registered` event |
| `inGame` | game scenario: joined bots that, like the app, then opened a new connection and received the game's state |
| `failed` | join errors, connection errors, timeouts. Each failure is also listed by reason |
| `unexpectedDisconnects` | registered bots that lost their socket before the run ended (outside chaos mode) |
| `chaosDisconnects` / `reconnected` | chaos mode: connections lost after joining / sessions resumed. They must be equal |
| `answersAccepted` / `answersSent` | game scenario: receipts with status `accepted` vs. answers sent |
| `gameOverSeen` | game scenario: bots that received `game_over` |

Bot nicknames include a per-run ID, so repeated runs against one lobby do not collide. The run fails when join success is below `MIN_SUCCESS_RATE`, join p95 exceeds `MAX_P95_MS`, any registered bot disconnects early, or (game scenario) a bot does not get into the game, misses `game_over`, or answers go unaccepted. The results also include `receivedMB`, the size of everything the bots received as JSON text, and `latency.enterGame`, the time from asking for the game's state to having it. The latest results are written to `last-run.json` (untracked).

## Verified runs

Local verification on one machine, one server process, disposable PostgreSQL 16 and Redis 7 (17 December 2026):

| Scenario | Result |
|---|---|
| `lobby`, 40 bots | 40/40 joined, 0 failed, join p95 48 ms |
| `game`, 25 bots, 3 questions | 25/25 joined, 75/75 answers accepted, 25/25 saw `game_over`, answer p95 81 ms |
| `lobby`, nonexistent PIN | exit code 1, `join success 0.0% < 99%` |

These are smoke-scale runs that prove the harness measures what it claims. They are not capacity figures. The larger runs of 21 December 2026, with up to 2,000 players, are in the root README under Load testing.

`results.lobby-baseline.json` is the October 2026 500-user lobby measurement from the previous harness, which did not decrement its connected counter, treated timeouts as successes and used a room broadcast as its receipt. Treat it as a historical lobby-join figure, not a benchmark.

### Two backends behind nginx (17 December 2026)

Same machine, `deploy/scale/` stack (2 backends, nginx, PostgreSQL 16, Redis 7): a 40-bot 3-question game had 40/40 joined, 120/120 answers accepted, 40/40 `game_over`, standings equal to the stored results, join p95 35 ms and answer p95 107 ms. Six runs killed one backend while the first question was open (3 per instance): every time, the 20 bots on the dead instance resumed on the other, all answers were accepted, all 40 bots saw `game_over` and the standings matched. These are smoke runs, not capacity figures.

## Scaling note

One backend instance and two behind nginx are both covered by these scenarios; see the root README's Scaling section for how to start the two-instance setup and for the measured results.
