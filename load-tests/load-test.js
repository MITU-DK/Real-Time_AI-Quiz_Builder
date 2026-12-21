/**
 * load-test.js — Socket.IO load tester for Quizmat
 *
 * Scenarios (SCENARIO env var):
 *   lobby (default)  Many bots join an existing lobby and hold their connections.
 *                    Requires TEST_PIN.
 *   game             Creates a game over REST, joins bots, starts it as the host and has every
 *                    bot answer every question until game_over. Requires HOST_TOKEN (or
 *                    HOST_EMAIL + HOST_PASSWORD) and QUIZ_ID.
 *
 * Every counter is explicit:
 *   attempted   bots launched
 *   connected   sockets that ever connected (cumulative)
 *   live/peak   sockets connected right now / the most at once
 *   joined      bots whose own join was acknowledged by a private player_registered event
 *   inGame      game scenario: joined bots that, like the app, then opened a new connection and got the game's state
 *   failed      join errors, connection errors, timeouts and unexpected disconnects
 * Answer timing (game scenario):
 *   ANSWER_SPREAD_MS=5000   each bot answers at a random moment within this time, like people do. The default, 0,
 *                    makes every bot answer in the same instant, which is the worst case. Keep it below the
 *                    quiz's time limit, or late answers are refused.
 * Chaos / multi-instance options (game scenario):
 *   RECONNECT=1      bots and the host reconnect after a dropped connection and resume their session
 *                    (rejoin_room / join_as_host), so a backend instance can be restarted under load.
 *   CHAOS_CMD="..."  shell command run once, when the host first sees question_start (for example
 *                    killing one backend container). Implies RECONNECT. A dropped connection is then
 *                    expected: it counts as chaosDisconnects, and every one of them must be matched by
 *                    a reconnect, every bot must still see game_over, and the final standings each bot
 *                    saw must equal the results stored by the server (standingsMatch).
 *   chaosDisconnects / reconnected   connections lost after joining / sessions resumed
 *
 * The process exits non-zero when a threshold is violated, so it can gate a pipeline.
 */
const { io } = require('../backend/node_modules/socket.io-client');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { exec } = require('node:child_process');

const env = (name, fallback) => process.env[name] ?? fallback;
const int = (name, fallback) => parseInt(env(name, String(fallback)), 10);

const TARGET = env('TARGET_URL', 'http://localhost:3001');
const SCENARIO = env('SCENARIO', 'lobby');
const MAX_USERS = int('MAX_USERS', 500);
const RAMP_SECS = int('RAMP_SECS', 30);
const HOLD_SECS = int('HOLD_SECS', 30);
const JOIN_TIMEOUT_MS = int('JOIN_TIMEOUT_MS', 15000);
const MIN_SUCCESS_RATE = parseFloat(env('MIN_SUCCESS_RATE', '99'));
const MAX_P95_MS = int('MAX_P95_MS', 1500);
const ANSWER_SPREAD_MS = int('ANSWER_SPREAD_MS', 0);
const RUN_ID = randomBytes(3).toString('hex'); // bot names never collide across runs against one lobby
const CHAOS_CMD = env('CHAOS_CMD', '');
const RECONNECT = env('RECONNECT', '') === '1' || Boolean(CHAOS_CMD);
const SOCKET_OPTIONS = { transports: ['websocket'], timeout: 10000,
  ...(RECONNECT ? { reconnection: true, reconnectionDelay: 500, reconnectionDelayMax: 2000 } : { reconnection: false }) };
const BATCH_SIZE = Math.max(1, Math.ceil(MAX_USERS / RAMP_SECS));

const stats = { attempted: 0, connected: 0, live: 0, peak: 0, joined: 0, failed: 0, unexpectedDisconnects: 0,
  answersSent: 0, answersAccepted: 0, answersRejected: 0, gameOverSeen: 0,
  chaosDisconnects: 0, reconnected: 0, inGame: 0 };
const failures = {};
const joinLatencies = [];
const enterLatencies = []; // from asking for the game's state to having it
const answerLatencies = [];
const received = { bytes: 0 }; // everything the bots received, as JSON text
const sockets = [];
const standingsSeen = []; // final standings each bot received in game_over
let chaosResult = null;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const fail = reason => { stats.failed++; failures[reason] = (failures[reason] ?? 0) + 1; };
const percentile = (values, p) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
};
const progress = () => process.stdout.isTTY && process.stdout.write(
  `\r  live ${stats.live} | peak ${stats.peak} | joined ${stats.joined} | failed ${stats.failed}   `);

function spawnBot(id, pin, { play }) {
  return new Promise(resolve => {
    const nickname = `Bot_${RUN_ID}_${id}`;
    const socket = io(`${TARGET}/game`, SOCKET_OPTIONS);
    sockets.push(socket);
    let settled = false, registered = false, gameOver = false, resuming = false, handingOver = false, inGame = false, pinData = null, t0 = 0, rejoinedAt = 0;
    const answered = new Set(); // question indexes this bot has an accepted or in-flight answer for
    const settle = outcome => { if (!settled) { settled = true; clearTimeout(timer); resolve(outcome); } };
    const timer = setTimeout(() => { fail('join timeout'); progress(); settle('timeout'); socket.disconnect(); }, JOIN_TIMEOUT_MS);

    socket.onAny((event, data) => { received.bytes += event.length + (data === undefined ? 0 : JSON.stringify(data).length); });
    socket.on('connect', () => {
      stats.connected++; stats.live++; stats.peak = Math.max(stats.peak, stats.live);
      if (registered) {
        // A new connection after joining: resume the same player with the credential from player_registered.
        if (handingOver) handingOver = false; else stats.reconnected++;
        rejoinedAt = Date.now();
        socket.emit('rejoin_room', { playerId: pinData.playerId, pin, resumeToken: pinData.resumeToken });
      } else {
        t0 = Date.now();
        socket.emit('join_room', { pin, nickname });
      }
      progress();
    });
    // player_registered goes only to the joining socket, so it is an unambiguous receipt for this bot.
    socket.on('player_registered', data => {
      if (data.nickname !== nickname || registered) return;
      registered = true; pinData = data;
      stats.joined++; joinLatencies.push(Date.now() - t0);
      progress();
      if (!play) { settle('ok'); return; }
      // Like the app: the join page hands over to the game page, which connects anew and asks for the game's state.
      handingOver = true;
      socket.disconnect().connect();
    });
    socket.on('error', message => {
      if (!registered) { fail(`join error: ${message}`); progress(); settle('error'); }
    });
    socket.on('connect_error', err => { fail(`connect error: ${err.message}`); progress(); settle('connect_error'); });
    socket.on('disconnect', () => {
      stats.live--;
      resuming = true;
      if (registered && !gameOver && !handingOver && !socket.__closing) {
        if (CHAOS_CMD) stats.chaosDisconnects++; else stats.unexpectedDisconnects++;
      }
      progress();
    });

    if (play) {
      const answer = questionIndex => {
        if (!registered || answered.has(questionIndex)) return;
        answered.add(questionIndex);
        const sentAt = Date.now();
        stats.answersSent++;
        socket.timeout(5000).emit('submit_answer', {
          pin, questionIndex, selectedOptionIndex: Math.floor(Math.random() * 4),
        }, (err, receipt) => {
          if (err || !receipt || receipt.status !== 'accepted') {
            stats.answersRejected++;
            answered.delete(questionIndex); // no receipt: a resumed session may try again
            return;
          }
          stats.answersAccepted++; answerLatencies.push(Date.now() - sentAt);
        });
      };
      // While a dropped session is resuming, nothing is sent: the reconciled snapshot below asks for the answer again.
      const answerInTime = questionIndex => {
        if (!ANSWER_SPREAD_MS) { answer(questionIndex); return; }
        setTimeout(() => { if (!resuming) answer(questionIndex); }, Math.random() * ANSWER_SPREAD_MS);
      };
      socket.on('question_start', question => answerInTime(question.questionIndex));
      // After a reconnect the question_start may have been missed: answer from the resumed snapshot.
      socket.on('reconciled', snapshot => {
        resuming = false;
        if (!inGame) { inGame = true; stats.inGame++; enterLatencies.push(Date.now() - rejoinedAt); settle('ok'); }
        if (snapshot.phase === 'question' && snapshot.question && snapshot.myAnswer === null) answerInTime(snapshot.question.questionIndex);
      });
      socket.on('game_over', data => {
        if (gameOver) return;
        gameOver = true; stats.gameOverSeen++;
        standingsSeen.push({ nickname, ...data });
      });
    }
    socket.__pinData = () => pinData;
  });
}

async function rampBots(pin, opts) {
  const launches = [];
  for (let sec = 0; sec < RAMP_SECS && stats.attempted < MAX_USERS; sec++) {
    for (let i = 0; i < BATCH_SIZE && stats.attempted < MAX_USERS; i++) {
      stats.attempted++;
      launches.push(spawnBot(stats.attempted, pin, opts));
    }
    await sleep(1000);
  }
  await Promise.all(launches);
}

async function api(pathname, { token, body } = {}) {
  const res = await fetch(`${TARGET}/api${pathname}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${pathname} -> ${res.status} ${data.error ?? ''}`);
  return data;
}

async function hostToken() {
  if (process.env.HOST_TOKEN) return process.env.HOST_TOKEN;
  if (!process.env.HOST_EMAIL || !process.env.HOST_PASSWORD) {
    throw new Error('Set HOST_TOKEN, or HOST_EMAIL and HOST_PASSWORD.');
  }
  return (await api('/auth/login', { body: { email: process.env.HOST_EMAIL, password: process.env.HOST_PASSWORD } })).token;
}

async function runLobby() {
  const pin = process.env.TEST_PIN;
  if (!pin) throw new Error('TEST_PIN is required for the lobby scenario.');
  console.log(`  PIN ${pin} | ${MAX_USERS} users | ramp ${RAMP_SECS}s | hold ${HOLD_SECS}s`);
  await rampBots(pin, { play: false });
  console.log(`\n  Ramp complete. Holding ${HOLD_SECS}s...`);
  await sleep(HOLD_SECS * 1000);
  return { pin };
}

// What each bot saw at the end (the top rows, its own row and its rank) must equal what the server stored.
function checkStandings(stored) {
  if (!stored) return { checked: false, match: false, reason: 'stored results unavailable' };
  const storedPlayers = new Map(stored.players.map(player => [player.nickname, player]));
  let mismatched = 0;
  for (const { nickname, finalLeaderboard, you } of standingsSeen) {
    const same = you?.players === storedPlayers.size && you.rank === storedPlayers.get(nickname)?.finalRank &&
      finalLeaderboard.some(entry => entry.nickname === nickname) &&
      finalLeaderboard.every(entry => storedPlayers.get(entry.nickname)?.score === entry.score);
    if (!same) mismatched++;
  }
  return { checked: true, match: mismatched === 0, botsCompared: standingsSeen.length, mismatched, storedPlayers: storedPlayers.size };
}

async function runGame() {
  if (!process.env.QUIZ_ID) throw new Error('QUIZ_ID is required for the game scenario.');
  const token = await hostToken();
  const { pin } = await api('/game/host', { token, body: { quizId: Number(process.env.QUIZ_ID) } });
  console.log(`  Game ${pin} created | ${MAX_USERS} players | ramp ${RAMP_SECS}s`);
  const host = io(`${TARGET}/game`, SOCKET_OPTIONS);
  sockets.push(host);
  const over = new Promise(resolve => host.on('game_over', resolve));
  // The host re-enters its rooms on every connection, including after a backend instance is lost.
  let hostConnects = 0;
  host.on('connect', () => { hostConnects++; host.emit('join_as_host', { pin, token }); });
  await new Promise((resolve, reject) => { host.once('connect', resolve); host.once('connect_error', reject); });
  if (CHAOS_CMD) {
    host.once('question_start', () => {
      const startedAtChaos = Date.now();
      console.log(`\n  CHAOS: running "${CHAOS_CMD}"`);
      exec(CHAOS_CMD, (error, stdout, stderr) => {
        chaosResult = { cmd: CHAOS_CMD, exitCode: error ? (error.code ?? 1) : 0, stdout: stdout.trim(), stderr: stderr.trim(),
          tookMs: Date.now() - startedAtChaos };
      });
    });
  }
  await rampBots(pin, { play: true });
  console.log('\n  Starting game...');
  host.emit('start_game', { pin });
  const timeoutMs = int('GAME_TIMEOUT_SECS', 300) * 1000;
  // The host's game_over can be lost if its own connection dropped, so the stored results are the other signal.
  const finishedInDatabase = (async () => {
    while (true) {
      await sleep(1000);
      const res = await fetch(`${TARGET}/api/game/${pin}/results`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
      if (res?.ok) return;
    }
  })();
  const outcome = await Promise.race([over.then(() => 'finished'), finishedInDatabase.then(() => 'finished'),
    sleep(timeoutMs).then(() => 'timeout')]);
  if (outcome === 'timeout') fail('game did not finish before GAME_TIMEOUT_SECS');
  // Results are stored slightly before the final game_over broadcast, so wait until every joined bot has it
  // (reconnecting bots included) before closing sockets; whoever is still missing is reported as a violation.
  const graceUntil = Date.now() + (RECONNECT ? 20000 : 8000);
  while (stats.gameOverSeen < stats.joined && Date.now() < graceUntil) await sleep(200);
  await sleep(300);
  const stored = await api(`/game/${pin}/results`, { token }).catch(() => null);
  // hostReconnects > 0 means the host itself lost its backend instance and re-entered its rooms.
  return { pin, outcome, hostReconnects: hostConnects - 1, standings: checkStandings(stored) };
}

async function main() {
  console.log(`\nQuizmat load test (${SCENARIO}) against ${TARGET}  run ${RUN_ID}`);
  const startedAt = Date.now();
  const detail = SCENARIO === 'game' ? await runGame() : await runLobby();
  sockets.forEach(s => { s.__closing = true; s.disconnect(); });
  await sleep(1000);

  const successRate = stats.attempted ? (stats.joined / stats.attempted) * 100 : 0;
  const result = {
    timestamp: new Date().toISOString(), scenario: SCENARIO, run: RUN_ID,
    config: { target: TARGET, maxUsers: MAX_USERS, rampSecs: RAMP_SECS, holdSecs: HOLD_SECS, answerSpreadMs: ANSWER_SPREAD_MS },
    stats: { ...stats, successRate: Number(successRate.toFixed(2)), durationSecs: Number(((Date.now() - startedAt) / 1000).toFixed(1)) },
    failures,
    receivedMB: Number((received.bytes / 1e6).toFixed(1)),
    latency: {
      join: { p50: percentile(joinLatencies, 50), p95: percentile(joinLatencies, 95), p99: percentile(joinLatencies, 99) },
      enterGame: { p50: percentile(enterLatencies, 50), p95: percentile(enterLatencies, 95), p99: percentile(enterLatencies, 99) },
      answer: { p50: percentile(answerLatencies, 50), p95: percentile(answerLatencies, 95), p99: percentile(answerLatencies, 99) },
    },
    detail: { ...detail, ...(chaosResult ? { chaos: chaosResult } : {}) },
  };

  const violations = [];
  if (successRate < MIN_SUCCESS_RATE) violations.push(`join success ${successRate.toFixed(1)}% < ${MIN_SUCCESS_RATE}%`);
  if (result.latency.join.p95 > MAX_P95_MS) violations.push(`join p95 ${result.latency.join.p95}ms > ${MAX_P95_MS}ms`);
  if (stats.unexpectedDisconnects > 0) violations.push(`${stats.unexpectedDisconnects} unexpected disconnects`);
  if (SCENARIO === 'game' && stats.inGame < stats.joined) violations.push(`only ${stats.inGame}/${stats.joined} joined bots got into the game`);
  if (SCENARIO === 'game' && stats.gameOverSeen < stats.joined) violations.push(`only ${stats.gameOverSeen}/${stats.joined} bots saw game_over`);
  if (SCENARIO === 'game' && CHAOS_CMD) {
    if (!chaosResult) violations.push('chaos command never ran');
    else if (chaosResult.exitCode !== 0) violations.push(`chaos command exited ${chaosResult.exitCode}: ${chaosResult.stderr}`);
    if (stats.chaosDisconnects !== stats.reconnected) {
      violations.push(`${stats.chaosDisconnects} connections lost but ${stats.reconnected} sessions resumed`);
    }
  } else if (SCENARIO === 'game' && stats.answersSent > 0 && stats.answersAccepted < stats.answersSent * (MIN_SUCCESS_RATE / 100)) {
    violations.push(`answers accepted ${stats.answersAccepted}/${stats.answersSent}`);
  }
  if (SCENARIO === 'game' && !detail.standings?.match) {
    violations.push(`final standings differ from stored results (${JSON.stringify(detail.standings)})`);
  }
  result.violations = violations;

  console.log('\n' + JSON.stringify({ stats: result.stats, failures, receivedMB: result.receivedMB, latency: result.latency }, null, 2));
  const out = path.join(__dirname, 'last-run.json');
  fs.writeFileSync(out, JSON.stringify(result, null, 2));
  console.log(`\nResults written to ${path.relative(process.cwd(), out)}`);
  if (violations.length) {
    console.error('\nFAILED:\n  - ' + violations.join('\n  - '));
    process.exit(1);
  }
  console.log('\nPASSED all thresholds.');
  process.exit(0);
}

main().catch(err => { console.error('\nLoad test aborted:', err.message); process.exit(2); });
