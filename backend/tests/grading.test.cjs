const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip, setupGame } = require('./gameHarness.cjs');

// grade_answer is the only place an answer is judged. true/false are verdicts; null means the answer does not fit the
// question and must not be stored.
test('grade_answer judges every question type and refuses answers that do not fit', { skip }, async t => {
  const { db } = await setupGame(t);
  const grade = async (type, correct, key, options, given) => (await db.query(
    'SELECT grade_answer($1,$2,$3::jsonb,$4::jsonb,$5::jsonb) AS ok',
    [type, correct, key === null ? null : JSON.stringify(key), JSON.stringify(options), JSON.stringify(given)])).rows[0].ok;
  const abcd = ['a', 'b', 'c', 'd'];

  for (const [given, want] of [[2, true], [1, false], [4, null], [-1, null], ['2', null], [[2], null], [1.5, null], [null, null]]) {
    assert.equal(await grade('single', 2, null, abcd, given), want, 'single ' + JSON.stringify(given));
  }
  assert.equal(await grade('true_false', 0, null, ['True', 'False'], 0), true);
  assert.equal(await grade('true_false', 0, null, ['True', 'False'], 2), null, 'only two options exist');

  for (const [given, want] of [[[0, 2], true], [[2, 0], true], [[0], false], [[0, 1, 2], false], [[1], false],
    [[], null], [[0, 0], null], [[0, 9], null], [0, null], ['a', null], [['0'], null]]) {
    assert.equal(await grade('multi', null, [0, 2], abcd, given), want, 'multi ' + JSON.stringify(given));
  }
  for (const [given, want] of [[[2, 0, 1], true], [[0, 1, 2], false], [[2, 0], null], [[2, 2, 1], null], [[0, 1, 3], null]]) {
    assert.equal(await grade('order', null, [2, 0, 1], ['a', 'b', 'c'], given), want, 'order ' + JSON.stringify(given));
  }
  for (const [given, want] of [['Paris', true], ['  pARIS ', true], ['city  of\tparis', true], ['Ｐａｒｉｓ', true], ['London', false],
    ['   ', null], [3, null], [['Paris'], null], ['x'.repeat(101), null]]) {
    assert.equal(await grade('text', null, ['Paris', 'City of Paris'], [], given), want, 'text ' + JSON.stringify(given));
  }
});

test('the database refuses a question whose options and key do not match its type', { skip }, async t => {
  const { db } = await setupGame(t);
  const insert = (type, options, correct, answer) => db.query(
    `INSERT INTO questions(quiz_id,type,question_text,options,correct_option_index,answer,question_order) VALUES (1,$1,'Q',$2::jsonb,$3,$4::jsonb,9)`,
    [type, JSON.stringify(options), correct, answer === null ? null : JSON.stringify(answer)]);
  const good = [['single', ['a', 'b'], 1, null], ['true_false', ['True', 'False'], 0, null], ['multi', ['a', 'b', 'c'], null, [0, 1]],
    ['order', ['a', 'b', 'c'], null, [2, 0, 1]], ['text', [], null, ['x']]];
  for (const row of good) await insert(...row);
  const bad = [['single', ['a', 'b'], 2, null], ['single', ['a', 'b'], null, null], ['single', ['a'], 0, null], ['single', ['a', ' '], 0, null],
    ['true_false', ['a', 'b', 'c'], 0, null], ['multi', ['a', 'b'], null, []], ['multi', ['a', 'b'], null, [0, 0]], ['multi', ['a', 'b'], null, [5]],
    ['multi', ['a', 'b'], null, null], ['order', ['a', 'b', 'c'], null, [0, 1]], ['order', ['a', 'b', 'c'], null, [0, 1, 1]], ['text', ['a'], null, ['x']],
    ['text', [], null, []], ['text', [], null, [' ']], ['riddle', ['a', 'b'], 0, null]];
  for (const row of bad) await assert.rejects(insert(...row), { code: '23514' }, JSON.stringify(row));
});
