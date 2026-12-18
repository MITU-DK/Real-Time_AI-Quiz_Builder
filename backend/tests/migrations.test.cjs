const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Set QUIZ_TEST_DATABASE_URL to a disposable PostgreSQL database to run this integration test.
test('versioned migrations upgrade an existing installation and enforce option shape', {
  skip: !process.env.QUIZ_TEST_DATABASE_URL,
}, async (t) => {
  const { Pool } = require('pg');
  const schema = 'quiz_test_' + randomUUID().replaceAll('-', '');
  const db = new Pool({ connectionString: process.env.QUIZ_TEST_DATABASE_URL, options: '-c search_path=' + schema });
  await db.query('CREATE SCHEMA ' + schema);
  t.after(async () => { try { await db.query('DROP SCHEMA ' + schema + ' CASCADE'); } finally { await db.end(); } });
  const dir = path.join(__dirname, '../src/db/migrations');
  const run = file => db.query(fs.readFileSync(path.join(dir, file), 'utf8'));

  // An installation created by the original schema, holding one valid and one malformed legacy question.
  await run('init.sql');
  await db.query(`
    INSERT INTO users(email,password_hash,display_name) VALUES ('t@example.test','x','Host');
    INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (1,'Quiz','Topic','easy');
    INSERT INTO questions(quiz_id,question_text,options,correct_option_index) VALUES (1,'Old','["A","B"]',0);`);

  const files = fs.readdirSync(dir).filter(name => name.endsWith('.sql') && name !== 'init.sql').sort();
  assert.ok(files.includes('002_options_shape_and_index_cleanup.sql'));
  for (const file of files) await run(file);
  for (const file of files) await run(file); // applying again must be harmless

  assert.equal((await db.query("SELECT 1 FROM pg_indexes WHERE schemaname = $1 AND indexname = 'idx_game_sessions_pin'", [schema])).rowCount, 0);
  const insert = options => db.query(
    'INSERT INTO questions(quiz_id,question_text,options,correct_option_index) VALUES (1,$1,$2::jsonb,0)', ['Q', JSON.stringify(options)]);
  await insert(['A', 'B', 'C', 'D']);
  await insert(['A', 'B']); // two to four options since the quiz builder
  for (const bad of [['A'], ['A', 'B', 'C', 'D', 'E'], ['A', 'B', 'C', 4], ['A', 'B', 'C', ' '], { a: 1 }]) {
    await assert.rejects(insert(bad), { code: '23514' }, JSON.stringify(bad));
  }
  // Scheduler lease columns exist after the upgrade.
  const columns = await db.query(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'game_sessions'", [schema]);
  for (const name of ['claimed_by', 'claim_until']) {
    assert.ok(columns.rows.some(row => row.column_name === name), `missing column ${name}`);
  }
  const tables = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = $1", [schema]);
  for (const name of ['assignments', 'assignment_attempts', 'attempt_answers']) {
    assert.ok(tables.rows.some(row => row.table_name === name), `missing table ${name}`);
  }
  const allColumns = await db.query("SELECT table_name || '.' || column_name AS name FROM information_schema.columns WHERE table_schema = $1", [schema]);
  for (const name of ['game_sessions.team_count', 'participants.team_index', 'responses.streak', 'responses.streak_bonus', 'questions.explanation', 'questions.type', 'questions.answer', 'questions.image_id', 'quizzes.version_of', 'responses.given', 'attempt_answers.given', 'game_sessions.weak_spots_summary', 'game_sessions.weak_spots_at']) {
    assert.ok(allColumns.rows.some(row => row.name === name), `missing column ${name}`);
  }
  // An explanation is capped at 500 characters by the database as well.
  await assert.rejects(db.query("UPDATE questions SET explanation = $1 WHERE question_text = 'Q'", ['x'.repeat(501)]), { code: '23514' });
  await db.query("UPDATE questions SET explanation = $1 WHERE question_text = 'Q'", ['x'.repeat(500)]);
  // The pre-existing row survives the upgrade untouched.
  assert.equal((await db.query("SELECT 1 FROM questions WHERE question_text = 'Old'")).rowCount, 1);
});
