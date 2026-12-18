const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip } = require('./gameHarness.cjs');
const { setupApi, EVERY_TYPE } = require('./builderApi.cjs');

async function library(t) {
  const api = await setupApi(t);
  const anyone = async path => { const res = await fetch(api.root + path); return { status: res.status, body: await res.json() }; };
  const create = async (title, { topic = 'General', user = 1, difficulty = 'easy', questions = EVERY_TYPE, publish = true } = {}) => {
    const { body: { quiz } } = await api.call('POST', '/api/quizzes', { title, topic, difficulty, questions }, user);
    if (publish) assert.equal((await api.call('PUT', `/api/quizzes/${quiz.id}/publication`, { published: true }, user)).status, 200);
    return quiz.id;
  };
  const titles = async query => (await anyone('/api/library' + query)).body.quizzes.map(q => q.title);
  return { ...api, anyone, create, titles };
}

test('only a published quiz is listed, until it is taken back or archived', { skip }, async t => {
  const { create, titles, call, anyone } = await library(t);
  const secret = await create('Secret', { publish: false });
  assert.deepEqual(await titles(''), []);
  assert.equal((await anyone(`/api/library/${secret}`)).status, 404);
  assert.equal((await call('POST', `/api/library/${secret}/copy`, undefined, 2)).status, 404);
  assert.equal((await call('PUT', `/api/quizzes/${secret}/publication`, { published: true }, 2)).status, 404, "another host's quiz");
  assert.equal((await call('PUT', `/api/quizzes/${secret}/publication`, { published: 'yes' })).status, 400);
  const published = await call('PUT', `/api/quizzes/${secret}/publication`, { published: true });
  assert.ok(published.body.published_at);
  assert.equal((await call('PUT', `/api/quizzes/${secret}/publication`, { published: true })).body.published_at, published.body.published_at, 'twice changes nothing');
  assert.deepEqual(await titles(''), ['Secret']);
  assert.equal((await call('PUT', `/api/quizzes/${secret}/publication`, { published: false })).body.published_at, null);
  assert.deepEqual(await titles(''), []);
  const other = await create('Archived');
  await call('DELETE', `/api/quizzes/${other}`);
  assert.deepEqual(await titles(''), []);
  assert.equal((await anyone(`/api/library/${other}`)).status, 404);
});

test('the public sees the questions but never an answer, an explanation or an account', { skip }, async t => {
  const { create, anyone } = await library(t);
  const id = await create('Open', { questions: EVERY_TYPE.map(q => ({ ...q, explanation: 'BECAUSE-WHY' })) });
  const { body } = await anyone(`/api/library/${id}`);
  assert.deepEqual([body.title, body.author, body.questions.length], ['Open', 'Host', 5]);
  assert.deepEqual(body.questions[0].options, ['A', 'B', 'C']);
  for (const q of body.questions) assert.deepEqual(Object.keys(q).sort(), ['id', 'image_id', 'options', 'points', 'question_text', 'time_limit_seconds', 'type']);
  const everything = JSON.stringify([body, (await anyone('/api/library')).body]);
  assert.doesNotMatch(everything, /BECAUSE|correct|"answer"|host_id|email|x\.test|City of Paris/);
});

test('search finds the start of words, in title or topic, titles first, and survives odd input', { skip }, async t => {
  const { create, titles, anyone } = await library(t);
  await create('Planets and moons', { topic: 'Space' });
  await create('Rockets', { topic: 'planet travel', difficulty: 'hard' });
  await create('Cooking', { topic: 'Food' });
  assert.deepEqual(await titles('?q=planet'), ['Planets and moons', 'Rockets']);   // the title match comes before the newer topic match
  assert.deepEqual(await titles('?q=PLAN%20moo'), ['Planets and moons']);
  assert.deepEqual(await titles('?q=planet&difficulty=hard'), ['Rockets']);
  assert.deepEqual(await titles('?q=nothing'), []);
  for (const odd of ["'", '%26%7C!', '(((', "a':*%20%26%20!b", '%5C', '%00', ':*']) {
    assert.equal((await anyone('/api/library?q=' + odd)).status, 200, odd);
  }
  assert.deepEqual(await titles('?q=%26%7C!'), [], 'nothing to search for is not a search for everything');
  assert.deepEqual(await titles('?q=%20'), ['Cooking', 'Rockets', 'Planets and moons']);
  for (const bad of ['?difficulty=x', '?limit=0', '?limit=500', '?cursor=zzz', '?cursor=W10', '?q=' + 'a'.repeat(101), '?q=a&q=b']) {
    assert.equal((await anyone('/api/library' + bad)).status, 400, bad);
  }
});

test('search finds words joined by punctuation, and words in other scripts', { skip }, async t => {
  const { create, titles } = await library(t);
  for (const title of ['Node.js basics', 'The war of 1914-1918', 'snake_case and C++', 'हिन्दी व्याकरण', 'Teacher’s día']) await create(title);
  for (const [q, title] of [['node.js', 'Node.js basics'], ['js', 'Node.js basics'], ['1918', 'The war of 1914-1918'], ['case', 'snake_case and C++'],
    ['हिन्दी', 'हिन्दी व्याकरण'], ['DÍA', 'Teacher’s día']]) {
    assert.deepEqual(await titles('?q=' + encodeURIComponent(q)), [title], q);
  }
});

test('pages never repeat or skip a quiz while others are being published', { skip }, async t => {
  const { create, anyone, db } = await library(t);
  for (let i = 1; i <= 7; i++) await create(`Quiz ${i}`, { topic: i % 2 ? 'maths' : 'sums for maths', questions: [EVERY_TYPE[0]] });
  await db.query("UPDATE quizzes SET published_at = '2026-01-01' WHERE title IN ('Quiz 3','Quiz 4','Quiz 5')");   // equal times
  for (const query of ['?limit=2', '?limit=2&q=maths', '?limit=3&q=quiz']) {
    const seen = [];
    let cursor = null, page = 0;
    do {
      const { body } = await anyone(`/api/library${query}${cursor ? '&cursor=' + cursor : ''}`);
      seen.push(...body.quizzes.map(q => q.title));
      cursor = body.nextCursor;
      if (page++ === 0) await create('Newer maths quiz', { questions: [EVERY_TYPE[0]] });
      assert.ok(page < 10);
    } while (cursor);
    const old = seen.filter(title => /^Quiz \d$/.test(title));
    assert.equal(new Set(old).size, 7, query);
    assert.equal(old.length, 7, query);
  }
});

test('a copy is complete, independent, and counted once per teacher', { skip }, async t => {
  const { create, call, anyone, db, root } = await library(t);
  const id = await create('Shared');
  assert.equal((await fetch(root + `/api/library/${id}/copy`, { method: 'POST' })).status, 401);
  const copy = await call('POST', `/api/library/${id}/copy`, undefined, 2);
  assert.equal(copy.status, 201);
  assert.deepEqual([copy.body.quiz.title, copy.body.quiz.host_id, copy.body.quiz.published_at], ['Shared', 2, null]);
  assert.equal(copy.body.quiz.questions.length, 5);
  assert.equal(copy.body.quiz.questions[0].correct_option_index, 1);                    // now with the answers
  await call('POST', `/api/library/${id}/copy`, undefined, 2);
  await call('POST', `/api/library/${id}/copy`, undefined, 1);                            // the author's own copy does not count
  assert.equal((await anyone('/api/library')).body.quizzes[0].copies, 1);
  assert.equal((await anyone(`/api/library/${id}`)).body.copies, 1);
  await call('PUT', `/api/quizzes/${id}`, { title: 'Changed', questions: [EVERY_TYPE[0]] });
  assert.equal((await call('GET', `/api/quizzes/${copy.body.quiz.id}`, undefined, 2)).body.questions.length, 5);
  assert.equal((await anyone(`/api/library/${id}`)).body.title, 'Changed');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM quizzes WHERE published_at IS NOT NULL')).rows[0].n, 1);
});

test('a copied quiz with a picture can be edited by its new owner, and its picture survives the author', { skip }, async t => {
  const { create, call, db, root, auth } = await library(t);
  const image = (await db.query("INSERT INTO question_images(host_id, mime, bytes, created_at) VALUES (1,'image/png','x', now() - interval '30 days') RETURNING id")).rows[0].id;
  const other = (await db.query("INSERT INTO question_images(host_id, mime, bytes) VALUES (1,'image/png','y') RETURNING id")).rows[0].id;
  const question = { ...EVERY_TYPE[0], image_id: image };
  const id = await create('Pictures', { questions: [question] });
  const { body: { quiz } } = await call('POST', `/api/library/${id}/copy`, undefined, 2);
  const edit = image_id => call('PUT', `/api/quizzes/${quiz.id}`, { title: 'Mine', questions: [{ ...question, question_text: 'New', image_id }] }, 2);
  assert.equal((await edit(image)).status, 200);
  assert.equal((await edit(other)).status, 400, 'a picture they never received');
  // The author takes the picture out of their quiz and uploads another, which is when unused pictures are cleaned up.
  await call('PUT', `/api/quizzes/${id}`, { title: 'Pictures', questions: [{ ...question, image_id: null }] });
  const form = new FormData();
  form.append('image', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')]), 'a.png');
  assert.equal((await fetch(root + '/api/images', { method: 'POST', headers: auth(1), body: form })).status, 201);
  assert.equal((await fetch(`${root}/api/images/${image}`)).status, 200);
});

test('editing a played, published quiz does not publish its old version', { skip }, async t => {
  const { create, call, titles, db } = await library(t);
  const id = await create('Played');
  await db.query("INSERT INTO game_sessions(quiz_id,host_id,pin,status) VALUES ($1,1,'777777','game_finished')", [id]);
  assert.equal((await call('PUT', `/api/quizzes/${id}`, { title: 'Played', questions: [EVERY_TYPE[1]] })).status, 200);
  assert.deepEqual(await titles(''), ['Played']);
});

test('browsing and searching use an index', { skip }, async t => {
  const { db } = await library(t);
  await db.query(`INSERT INTO quizzes(host_id, title, topic, difficulty, published_at)
    SELECT 1, 'Quiz ' || md5(i::text), 'topic ' || md5((i * 7)::text), 'easy', now() - i * interval '1 minute' FROM generate_series(1, 20000) i`);
  await db.query('ANALYZE quizzes');
  const { libraryPage } = require('../src/services/library');
  const plan = async options => {
    const { text, values } = libraryPage({ limit: 24, cursor: null, words: [], difficulty: null, ...options });
    return (await db.query('EXPLAIN ' + text, values)).rows.map(r => r['QUERY PLAN']).join('\n');
  };
  for (const [options, index] of [[{}, 'idx_quizzes_published'], [{ cursor: [0, Date.now() - 1e8, 50] }, 'idx_quizzes_published'], [{ words: ['c4ca'] }, 'idx_quizzes_search']]) {
    const text = await plan(options);
    assert.match(text, new RegExp(index));
    assert.doesNotMatch(text, /Seq Scan on quizzes/);
  }
});
