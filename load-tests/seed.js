/**
 * seed.js — creates a throwaway host account and a quiz on a running QuizArena server, then prints
 * the environment variables the game scenario needs:
 *
 *   eval "$(TARGET_URL=http://localhost:3001 node load-tests/seed.js)"
 *   SCENARIO=game node load-tests/load-test.js
 *
 * Use it only against a local or test deployment: it registers a new account on every run.
 */
const { randomBytes } = require('node:crypto');

const TARGET = process.env.TARGET_URL ?? 'http://localhost:3001';
const QUESTIONS = Number(process.env.QUESTIONS ?? 3);
const TIME_LIMIT_SECONDS = Number(process.env.TIME_LIMIT_SECONDS ?? 10);

async function post(pathname, body, token) {
  const res = await fetch(`${TARGET}/api${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${pathname} -> ${res.status} ${data.error ?? ''}`);
  return data;
}

(async () => {
  const id = randomBytes(4).toString('hex');
  const { token } = await post('/auth/register', {
    email: `loadtest-${id}@example.test`, password: randomBytes(12).toString('hex'), display_name: `Load test ${id}`,
  });
  const quiz = await post('/quizzes', {
    title: `Load test ${id}`, topic: 'Load test', difficulty: 'easy',
    questions: Array.from({ length: QUESTIONS }, (_, i) => ({
      question_text: `Question ${i + 1}?`, options: ['A', 'B', 'C', 'D'], correct_option_index: i % 4,
      time_limit_seconds: TIME_LIMIT_SECONDS,
    })),
  }, token);
  const quizId = quiz.id ?? quiz.quiz?.id;
  if (!quizId) throw new Error(`could not read the quiz id from ${JSON.stringify(quiz).slice(0, 200)}`);
  console.log(`export HOST_TOKEN=${token} QUIZ_ID=${quizId}`);
})().catch(error => { console.error('seed failed:', error.message); process.exit(1); });
