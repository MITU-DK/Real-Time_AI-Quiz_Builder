const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip } = require('./gameHarness.cjs');
const { setupApi } = require('./builderApi.cjs');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('question images: upload, serve, attach, and stay private to their owner when attaching', { skip }, async t => {
  const { call, root, auth, db } = await setupApi(t);
  const upload = async (bytes, type = 'image/png', user = 1) => {
    const form = new FormData();
    form.append('image', new Blob([bytes], { type }), 'photo.png');
    const res = await fetch(root + '/api/images', { method: 'POST', headers: user ? auth(user) : {}, body: form });
    return { status: res.status, body: await res.json() };
  };
  const { status, body: { id } } = await upload(PNG);
  assert.equal(status, 201);

  const served = await fetch(`${root}/api/images/${id}`);                    // players have no account
  assert.equal(served.status, 200);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), PNG);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.match(served.headers.get('cache-control'), /immutable/);
  assert.equal(served.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');

  assert.equal((await upload(PNG, 'image/png', null)).status, 401);
  assert.equal((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), 'image/png')).status, 415, 'the bytes decide, not the label');
  assert.equal((await upload(Buffer.concat([PNG, Buffer.alloc(2_100_000)]))).status, 413);
  assert.equal((await fetch(root + '/api/images/not-an-id')).status, 404);
  assert.equal((await fetch(root + '/api/images/00000000-0000-4000-8000-000000000000')).status, 404);

  const quiz = { title: 'P', topic: 'T', difficulty: 'easy', questions: [{ question_text: 'What is this?', options: ['a', 'b'], correct_option_index: 0, image_id: id }] };
  assert.equal((await call('POST', '/api/quizzes', quiz)).body.quiz.questions[0].image_id, id);
  assert.equal((await call('POST', '/api/quizzes', quiz, 2)).status, 400, "another host's image");

  // Images nobody uses are dropped a week later, when the same host uploads again. Used ones stay.
  const unused = (await upload(PNG)).body.id;
  await db.query("UPDATE question_images SET created_at = now() - interval '8 days'");
  await upload(PNG);
  assert.deepEqual([(await fetch(`${root}/api/images/${id}`)).status, (await fetch(`${root}/api/images/${unused}`)).status], [200, 404]);
});
