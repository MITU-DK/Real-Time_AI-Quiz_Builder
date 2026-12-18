const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { skip, setupGame } = require('./gameHarness.cjs');

process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || 'test-key-not-used';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'local-test-only';
const validation = require('../src/schemas/quizValidation');
const { groq } = require('../src/config/groq');
const ai = require('../src/services/ai.service');

const QUESTION = { question_text: 'Q?', options: ['A', 'B', 'C', 'D'], correct_option_index: 0 };

test('cleanExplanation trims, drops empty or non-text values and cuts at 500 characters', () => {
  assert.equal(validation.cleanExplanation('  Because light.  '), 'Because light.');
  for (const empty of ['', '   ', undefined, null, 5, {}, ['x']]) assert.equal(validation.cleanExplanation(empty), null, String(empty));
  assert.equal(validation.cleanExplanation('x'.repeat(600)).length, 500);
});

test('a question may carry an explanation of up to 500 characters, or none', () => {
  for (const explanation of [undefined, null, '', 'Because.', 'x'.repeat(500)]) {
    assert.ok(validation.readQuestion({ ...QUESTION, explanation }), String(explanation).slice(0, 10));
  }
  for (const explanation of ['x'.repeat(501), 5, {}, true]) {
    assert.equal(validation.readQuestion({ ...QUESTION, explanation }), null, String(explanation).slice(0, 10));
  }
});

test('validateDraft repairs a bad explanation instead of rejecting the whole draft', () => {
  const draft = (explanations) => JSON.stringify({
    quiz_title: 'T', quiz_difficulty: 'easy', time_limit_seconds: 10, points: 100,
    questions: explanations.map(explanation => ({ ...QUESTION, ...(explanation === 'MISSING' ? {} : { explanation }) })),
  });
  const out = validation.validateDraft(draft([123, 'x'.repeat(900), 'MISSING', '  fine  ', '']), 5, 'easy');
  assert.deepEqual(out.questions.map(q => q.explanation === null ? null : q.explanation.length), [null, 500, null, 4, null]);
  assert.equal(out.questions[3].explanation, 'fine');
});

function fakeProvider(t, questions) {
  const calls = [];
  t.mock.method(groq.chat.completions, 'create', async (args) => {
    calls.push(args);
    return { choices: [{ message: { content: JSON.stringify({
      quiz_title: 'T', quiz_difficulty: 'easy', time_limit_seconds: 10, points: 100, questions,
    }) } }] };
  });
  return calls;
}
const system = (calls) => calls[0].messages.find(m => m.role === 'system').content;

test('topic generation asks for an explanation and returns it', async (t) => {
  const calls = fakeProvider(t, [{ ...QUESTION, explanation: 'Light bends in water.' }]);
  const draft = await ai.generateQuiz('Optics', 'easy', 1);
  assert.match(system(calls), /"explanation"/);
  assert.equal(draft.questions[0].explanation, 'Light bends in water.');
});

test('material generation asks for an explanation and keeps only a clean one', async (t) => {
  const material = 'Photosynthesis happens in the chloroplast of plant cells. It turns light into chemical energy.';
  const calls = fakeProvider(t, [
    { ...QUESTION, source_snippet: 'Photosynthesis happens in the chloroplast', explanation: 'It happens in the chloroplast.' },
    { ...QUESTION, source_snippet: 'Photosynthesis happens in the chloroplast', explanation: 42 },
  ]);
  const draft = await ai.generateQuizFromMaterial(material, 'easy', 2);
  assert.match(system(calls), /"explanation"/);
  assert.deepEqual(draft.questions.map(q => q.explanation), ['It happens in the chloroplast.', null]);
});

test('explanations are stored when a quiz is created or edited, and an over-long one is refused', { skip }, async (t) => {
  const { db } = await setupGame(t, { questions: 0 });
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const { signToken } = require('../src/controllers/auth/utils');
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + signToken(1, 'h@x.test') };
  const send = (method, path, body) => fetch(root + path, { method, headers, body: JSON.stringify(body) });

  const body = (explanations) => ({
    title: 'Optics', topic: 'Light', difficulty: 'easy',
    questions: explanations.map(explanation => ({ ...QUESTION, explanation })),
  });
  const created = await send('POST', '/api/quizzes', body(['  Light bends.  ', '', undefined]));
  assert.equal(created.status, 201);
  const quiz = (await created.json()).quiz;
  assert.deepEqual(quiz.questions.map(q => q.explanation), ['Light bends.', null, null]);
  assert.deepEqual((await db.query('SELECT explanation FROM questions WHERE quiz_id = $1 ORDER BY question_order', [quiz.id])).rows.map(r => r.explanation), ['Light bends.', null, null]);

  assert.equal((await send('POST', '/api/quizzes', body(['x'.repeat(501)]))).status, 400);

  let current = quiz.questions; // an edit answers with the saved questions, whose ids are new when anything changed
  const edit = (explanations) => ({
    title: 'Optics v2',
    questions: current.map((q, i) => ({ id: q.id, question_text: q.question_text, options: q.options, correct_option_index: q.correct_option_index, explanation: explanations[i] })),
  });
  const updated = await send('PUT', `/api/quizzes/${quiz.id}`, edit([null, 'Added later.', '']));
  assert.equal(updated.status, 200);
  current = (await updated.json()).questions;
  assert.deepEqual(current.map(q => q.explanation), [null, 'Added later.', null]);
  assert.equal((await send('PUT', `/api/quizzes/${quiz.id}`, edit(['x'.repeat(501), null, null]))).status, 400);
  // An edit that does not mention explanations leaves them alone.
  const untouched = await send('PUT', `/api/quizzes/${quiz.id}`, { title: 'Optics v3', questions: current.map(q => ({ id: q.id, question_text: q.question_text, options: q.options, correct_option_index: q.correct_option_index })) });
  assert.equal(untouched.status, 200);
  assert.deepEqual((await untouched.json()).questions.map(q => q.explanation), [null, 'Added later.', null]);
});
