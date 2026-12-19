const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip } = require('./gameHarness.cjs');
const { setupApi } = require('./builderApi.cjs');

test('the AI rewrites one question, and a bad reply never reaches the teacher', { skip }, async t => {
  const { call } = await setupApi(t);
  const { groq } = require('../src/config/groq');
  let reply, prompts = [];
  t.mock.method(groq.chat.completions, 'create', async input => {
    prompts.push(input.messages.map(m => m.content).join('\n'));
    if (reply instanceof Error) throw reply;
    return { choices: [{ message: { content: typeof reply === 'string' ? reply : JSON.stringify(reply) } }] };
  });
  const question = { question_text: 'Old question?', options: ['a', 'b', 'c', 'd'], correct_option_index: 0 };
  const body = { topic: 'Space', difficulty: 'hard', question, avoid: ['Other question?'] };
  const fresh = { question_text: 'New question?', options: ['w', 'x', 'y', 'z'], correct_option_index: 2, explanation: 'Because.' };

  reply = fresh;
  const ok = await call('POST', '/api/quizzes/regenerate-question', body);
  assert.equal(ok.status, 200);
  const { options, correct_option_index: right, ...rest } = ok.body.question; // the options come back in a random order
  assert.deepEqual([rest, [...options].sort(), options[right]], [{ question_text: 'New question?', explanation: 'Because.' }, fresh.options, 'y']);
  assert.match(prompts[0], /Old question\?/);
  assert.match(prompts[0], /Other question\?/);

  for (const bad of [{ ...fresh, options: ['w', 'x'] }, { ...fresh, correct_option_index: 4 }, { ...fresh, question_text: 'old  question?' }, 'not json', new Error('secret provider detail')]) {
    reply = bad;
    const res = await call('POST', '/api/quizzes/regenerate-question', body);
    assert.equal(res.status, 502, JSON.stringify(bad));
    assert.ok(!/secret/.test(JSON.stringify(res.body)));
  }
  for (const wrong of [{ ...body, topic: '' }, { ...body, difficulty: 'x' }, { ...body, question: null }, { ...body, avoid: 'x' }, { ...body, avoid: Array(21).fill('q') }]) {
    assert.equal((await call('POST', '/api/quizzes/regenerate-question', wrong)).status, 400);
  }
});
