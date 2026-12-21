// Shared by the live-game integration tests: a throwaway schema with every migration applied, the app's pool pointed
// at it, a fake Socket.IO namespace that records what was emitted, and fake sockets for a host and players.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const skip = !process.env.QUIZ_TEST_DATABASE_URL;

// Answering a question may look in Redis who is away. An open connection would keep the test process alive.
require('node:test').after(() => require('../src/config/redis').redis.disconnect());

// The parts of a Socket.IO namespace the handlers use, with nobody connected. `to(room)` returns what records the emits.
const fakeNamespace = to => ({ to, local: { to }, adapter: { rooms: new Map() }, sockets: new Map(), serverSideEmit() {} });

async function setupGame(t, { questions = 3, status = 'lobby_waiting', phase = null } = {}) {
  const { Pool } = require('pg');
  const schema = 'quiz_test_' + randomUUID().replaceAll('-', '');
  const db = new Pool({ connectionString: process.env.QUIZ_TEST_DATABASE_URL, options: '-c search_path=' + schema });
  await db.query('CREATE SCHEMA ' + schema);
  t.after(async () => { try { await db.query('DROP SCHEMA ' + schema + ' CASCADE'); } finally { await db.end(); } });
  const dir = path.join(__dirname, '../src/db/migrations');
  for (const file of ['init.sql', ...fs.readdirSync(dir).filter(n => n.endsWith('.sql') && n !== 'init.sql').sort()]) {
    await db.query(fs.readFileSync(path.join(dir, file), 'utf8'));
  }
  await db.query(`
    INSERT INTO users(email,password_hash,display_name) VALUES ('h@x.test','x','Host'),('o@x.test','x','Other');
    INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (1,'Quiz','T','easy');`);
  for (let i = 0; i < questions; i++) {
    await db.query(`INSERT INTO questions(quiz_id,question_text,options,correct_option_index,question_order,time_limit_seconds,points)
                    VALUES (1,$1,'["a","b","c","d"]',0,$2,20,1000)`, ['Q' + (i + 1), i]);
  }
  await db.query(`INSERT INTO game_sessions(quiz_id,host_id,pin,status,phase,due_at) VALUES
    (1,1,'123456',$1,$2, CASE WHEN $2::text IS NULL THEN NULL ELSE now() + interval '1 hour' END)`, [status, phase]);

  const pool = require('../src/db/pool').default;
  t.mock.method(pool, 'query', (...args) => db.query(...args));
  t.mock.method(pool, 'connect', () => db.connect());
  t.mock.method(console, 'error', () => {});

  // A namespace that records every emit as { room, event, payload }.
  const emitted = [];
  const namespace = fakeNamespace(room => ({
    emit: (event, payload) => emitted.push({ room, event, payload }),
    disconnectSockets: () => emitted.push({ room, event: 'disconnect' }),
  }));
  const eventsOf = name => emitted.filter(e => e.event === name);

  // A fake socket: handlers register with .on(); tests fire them with .fire(event, payload, ack).
  const makeSocket = data => {
    const handlers = new Map();
    const sent = [];
    return {
      id: 's' + Math.random().toString(36).slice(2), data, sent, joined: [], disconnected: false,
      on: (event, handler) => handlers.set(event, handler),
      emit: (event, payload) => sent.push({ event, payload }),
      join: async function (rooms) { this.joined.push(...[].concat(rooms)); },
      fire: (event, payload, ack) => handlers.get(event)(payload, ack),
    };
  };
  const hostSocket = (pin = '123456', userId = 1) => makeSocket({ host: { userId, pin, expiresAt: Date.now() + 3_600_000 } });
  const playerSocket = (playerId, pin = '123456') => makeSocket({ playerSession: { sessionId: 1, pin, playerId }, nickname: 'P' + playerId });

  const addPlayer = async (nickname, extra = {}) =>
    (await db.query('INSERT INTO participants(session_id,nickname,team_index) VALUES (1,$1,$2) RETURNING id', [nickname, extra.teamIndex ?? null])).rows[0].id;

  return { db, pool, namespace, emitted, eventsOf, hostSocket, playerSocket, makeSocket, addPlayer };
}

module.exports = { skip, setupGame, fakeNamespace };
