const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash } = require('node:crypto');
const { skip } = require('./gameHarness.cjs');
const { setupApi, EVERY_TYPE } = require('./builderApi.cjs');

const DAY = 86_400_000;
const day = (offset = 0) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const hash = token => createHash('sha256').update(token).digest('hex');
const GAME_TOKEN = 'a'.repeat(64);

test('a question comes back after 1, 3 and 7 days, and a wrong answer starts again', () => {
  const { afterAnswer } = require('../src/services/practice');
  assert.deepEqual(afterAnswer(0, true), { step: 1, waitDays: 3 });
  assert.deepEqual(afterAnswer(1, true), { step: 2, waitDays: 7 });
  assert.deepEqual(afterAnswer(2, true), { step: 3, waitDays: null });            // learned
  for (const step of [0, 1, 2]) assert.deepEqual(afterAnswer(step, false), { step: 0, waitDays: 1 });
});

async function practice(t) {
  const api = await setupApi(t);
  const call = async (method, path, body, token) => {
    const res = await fetch(api.root + path, { method, headers: { 'content-type': 'application/json', ...(token && { 'X-Practice-Token': token }) },
      body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const { body: { quiz } } = await api.call('POST', '/api/quizzes', { title: 'P', topic: 'T', difficulty: 'easy', questions: EVERY_TYPE.map(q => ({ ...q, explanation: 'BECAUSE' })) });
  // A student does the homework with these answers, one per question; undefined means it was not answered in time.
  const homework = async (answers) => {
    const { body: { code } } = await api.call('POST', '/api/assignments', { quizId: quiz.id, deadline: new Date(Date.now() + DAY).toISOString() });
    const started = await call('POST', `/api/a/${code}/start`, { nickname: 'Asha' });
    const token = started.body.attemptToken;
    const look = () => fetch(`${api.root}/api/a/${code}/attempt`, { headers: { 'X-Attempt-Token': token } });
    for (const [index, body] of answers.entries()) {
      if (body === undefined) {
        await api.db.query("UPDATE assignment_attempts SET question_started_at = now() - interval '1 hour' WHERE resume_token_hash = $1", [hash(token)]);
        await look();
        continue;
      }
      const res = await fetch(`${api.root}/api/a/${code}/answer`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Attempt-Token': token }, body: JSON.stringify({ questionIndex: index, ...body }) });
      assert.equal(res.status, 200);
    }
    return { from: 'homework', code, token };
  };
  const collect = (source, token) => call('POST', '/api/practice', { ...source, day: day() }, token);
  const shift = days => api.db.query('UPDATE practice_cards SET due_on = due_on - $1::int', [days]);   // time passes
  const state = async token => (await call('GET', `/api/practice?day=${day()}`, undefined, token)).body;
  return { ...api, send: call, quiz, homework, collect, shift, state };
}
const RIGHT = [{ selectedOptionIndex: 1 }, { selectedOptionIndex: 0 }, { answer: [0, 2] }, null, { answer: 'paris' }];
const WRONG = [{ selectedOptionIndex: 0 }, { selectedOptionIndex: 1 }, { answer: [1] }, null, { answer: 'Rome' }];
const orderKey = quiz => quiz.questions[3].answer;

test('homework mistakes are collected once, and come back with the answer hidden until it is given', { skip }, async t => {
  const { homework, collect, shift, state, send, quiz } = await practice(t);
  const source = await homework([RIGHT[0], WRONG[1], RIGHT[2], { answer: orderKey(quiz) }, undefined]);
  const first = await collect(source);
  assert.deepEqual([first.status, first.body.mistakes, first.body.added], [201, 2, 2]);
  const token = first.body.practiceToken;
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.deepEqual(await state(token), { due: 0, learned: 0, total: 2, next: { day: day(1), count: 2 }, card: null });

  await shift(1);
  const due = await state(token);
  assert.deepEqual([due.due, due.next], [2, null]);
  assert.deepEqual([due.card.type, due.card.text, due.card.options, due.card.step], ['true_false', 'Water is wet', ['True', 'False'], 0]);
  assert.doesNotMatch(JSON.stringify(due), /BECAUSE|orrect|"answer"/);

  const right = await send('POST', '/api/practice/answer', { cardId: due.card.id, day: day(), selectedOptionIndex: 0 }, token);
  assert.deepEqual([right.body.status, right.body.correct, right.body.correctOptionIndex, right.body.explanation, right.body.nextDay], ['accepted', true, 0, 'BECAUSE', day(3)]);
  assert.equal(right.body.state.card.type, 'text');

  const again = await collect(source, token);                                    // pressing the button again keeps the progress
  assert.deepEqual([again.body.practiceToken, again.body.mistakes, again.body.added], [token, 2, 0]);
  assert.equal((await state(token)).next.day, day(3));
});

test('a right answer moves every type of question on until it is learned; a wrong one starts it again', { skip }, async t => {
  const { homework, collect, shift, state, send, quiz } = await practice(t);
  const token = (await collect(await homework([undefined, undefined, undefined, undefined, undefined]))).body.practiceToken;
  const right = { ...Object.fromEntries(['single', 'true_false', 'multi', 'order', 'text'].map((type, i) => [type, RIGHT[i]])), order: { answer: orderKey(quiz) } };
  const round = async answerFor => {
    let now = await state(token);
    const seen = [];
    while (now.card) {
      const { body } = await send('POST', '/api/practice/answer', { cardId: now.card.id, day: day(), ...answerFor(now.card) }, token);
      assert.equal(body.status, 'accepted');
      seen.push([now.card.type, body.correct, body.nextDay]);
      now = body.state;
    }
    return seen;
  };
  await shift(1);
  assert.deepEqual((await round(card => right[card.type])).map(r => r.slice(1)), Array(5).fill([true, day(3)]));
  await shift(2);
  assert.equal((await state(token)).due, 0, 'the third day is not here yet');
  await shift(1);
  const second = await round(card => (card.type === 'text' ? { answer: 'Rome' } : right[card.type]));
  assert.deepEqual(second.filter(r => r[0] === 'text'), [['text', false, day(1)]]);
  await shift(7);
  await round(card => right[card.type]);
  const end = await state(token);
  assert.deepEqual([end.learned, end.total, end.due, end.next], [4, 5, 0, { day: day(3), count: 1 }]);
});

test('two taps at once move a question one step', { skip }, async t => {
  const { homework, collect, shift, state, send, db } = await practice(t);
  const token = (await collect(await homework([WRONG[0], ...Array(4).fill(undefined)]))).body.practiceToken;
  await shift(1);
  const { card } = await state(token);
  // The question's row is held until both requests wait, so they really overlap.
  const holder = await db.connect();
  let replies;
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM practice_cards WHERE id = $1 FOR UPDATE', [card.id]);
    const sent = [1, 2].map(() => send('POST', '/api/practice/answer', { cardId: card.id, day: day(), selectedOptionIndex: 1 }, token));
    for (let waiting = 0, tries = 0; waiting < 2; tries++) {
      assert.ok(tries < 100, 'both requests should be waiting');
      await new Promise(resolve => setTimeout(resolve, 50));
      waiting = (await db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%practice_%'")).rows[0].n;
    }
    await holder.query('COMMIT');
    replies = await Promise.all(sent);
  } finally { holder.release(); }
  assert.deepEqual(replies.map(r => r.body.status).sort(), ['accepted', 'not_due']);
  assert.ok(replies.filter(r => r.body.status === 'not_due').every(r => r.body.correctOptionIndex === undefined));
  assert.equal((await db.query('SELECT step FROM practice_cards WHERE id = $1', [card.id])).rows[0].step, 1);
});

test('live games: only a finished game, only the player who holds the token, and a later mistake starts a question again', { skip }, async t => {
  const { db, collect, state, shift, send } = await practice(t);
  const play = async (pin, status) => {
    const session = (await db.query(`INSERT INTO game_sessions(quiz_id,host_id,pin,status,current_question_index,finished_at)
      VALUES (1,1,$1,$2::text,1, CASE WHEN $2::text = 'game_finished' THEN clock_timestamp() END) RETURNING id`, [pin, status])).rows[0].id;
    const player = (await db.query('INSERT INTO participants(session_id,nickname,resume_token_hash) VALUES ($1,$2,$3) RETURNING id', [session, 'P', hash(GAME_TOKEN)])).rows[0].id;
    await db.query(`INSERT INTO responses(session_id,participant_id,question_id,selected_option_index,is_correct,response_time_ms,points_awarded) VALUES ($1,$2,1,1,false,10,0)`, [session, player]);
    return { from: 'game', code: pin, token: GAME_TOKEN };
  };
  assert.equal((await collect(await play('200001', 'in_progress'))).status, 404);
  const game = await play('200002', 'game_finished');
  assert.equal((await collect({ ...game, token: 'b'.repeat(64) })).status, 404);
  assert.equal((await collect({ ...game, from: 'homework' })).status, 404);
  const { body } = await collect(game);
  assert.equal(body.mistakes, 2, 'question 3 was never asked: the game stopped at question 2');
  await shift(1);
  const { card } = await state(body.practiceToken);
  await send('POST', '/api/practice/answer', { cardId: card.id, day: day(), selectedOptionIndex: 0 }, body.practiceToken);
  const later = await collect(await play('200003', 'game_finished'), body.practiceToken);
  assert.deepEqual([later.body.practiceToken, later.body.added], [body.practiceToken, 2]);
  assert.deepEqual((await db.query('SELECT step, due_on::text FROM practice_cards')).rows, Array(2).fill({ step: 0, due_on: day(1) }));
});

test('nothing to practise makes no list, unfinished homework is refused, and bad input is a 400', { skip }, async t => {
  const { homework, collect, send, quiz, db, shift, state } = await practice(t);
  const perfect = await collect(await homework([RIGHT[0], RIGHT[1], RIGHT[2], { answer: orderKey(quiz) }, RIGHT[4]]));
  assert.deepEqual([perfect.status, perfect.body], [200, { practiceToken: null, mistakes: 0, added: 0 }]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM practice_lists')).rows[0].n, 0);
  assert.equal((await collect(await homework([WRONG[0]]))).status, 404);

  const source = await homework(Array(5).fill(undefined));
  const { body: { practiceToken: token } } = await collect(source);
  for (const bad of [undefined, 'today', '2026-13-45', day(2), day(-2)]) {
    assert.equal((await send('POST', '/api/practice', { ...source, day: bad }, token)).status, 400, String(bad));
    assert.equal((await send('GET', `/api/practice?day=${bad ?? ''}`, undefined, token)).status, 400, String(bad));
  }
  for (const bad of [{ from: 'x' }, { code: 5 }, { token: 'short' }]) assert.equal((await collect({ ...source, ...bad })).status, 400);
  await shift(1);
  const { card } = await state(token);
  const reply = body => send('POST', '/api/practice/answer', { cardId: card.id, day: day(), ...body }, token);
  assert.equal((await reply({})).status, 400);
  assert.equal((await reply({ selectedOptionIndex: 3 })).status, 400, 'the question has three options');
  assert.equal((await reply({ cardId: 999999, selectedOptionIndex: 0 })).status, 404);
  assert.equal((await state(token)).due, 5, 'none of that counted as an answer');
});

test('a list is private to its token, survives an edited quiz, and can be deleted; old lists are cleaned up', { skip }, async t => {
  const { homework, collect, send, state, shift, db, call, quiz } = await practice(t);
  const source = await homework(Array(5).fill(undefined));
  const token = (await collect(source)).body.practiceToken;
  const other = (await collect(source)).body.practiceToken;                       // another browser, without the first token
  assert.notEqual(token, other);
  await db.query("UPDATE assignments SET deadline = now() - interval '1 minute'");
  assert.equal((await call('PUT', `/api/quizzes/${quiz.id}`, { title: 'New', questions: [EVERY_TYPE[0]] })).status, 200);
  await call('DELETE', `/api/quizzes/${quiz.id}`);
  await shift(1);
  const mine = await state(token);
  assert.equal(mine.due, 5);
  assert.equal((await send('POST', '/api/practice/answer', { cardId: mine.card.id, day: day(), selectedOptionIndex: 1 }, other)).status, 404, "another list's question");

  for (const none of [undefined, 'c'.repeat(64), 'zzz']) assert.equal((await send('GET', `/api/practice?day=${day()}`, undefined, none)).status, 404);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM practice_lists WHERE token_hash = $1', [token])).rows[0].n, 0, 'only the hash is stored');
  assert.equal((await send('DELETE', '/api/practice', undefined, token)).status, 200);
  assert.equal((await send('GET', `/api/practice?day=${day()}`, undefined, token)).status, 404);
  assert.equal((await state(other)).total, 5);

  await db.query("UPDATE practice_lists SET last_used_at = now() - interval '181 days'");
  const fresh = (await collect(source, token)).body.practiceToken;                // a deleted list gets a new token
  assert.notEqual(fresh, token);
  assert.equal((await send('GET', `/api/practice?day=${day()}`, undefined, other)).status, 404);
});
