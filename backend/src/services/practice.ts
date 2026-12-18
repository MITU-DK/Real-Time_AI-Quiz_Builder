import { createHash, randomBytes } from 'node:crypto';
import { PoolClient } from 'pg';
import type { QuestionType } from '../schemas/quizValidation';

// Smart practice. A question a student got wrong first comes back after one day; every right answer makes the next wait
// longer, and after the last one the question is learned. A wrong answer starts it again.
const WAIT_DAYS = [1, 3, 7];
const DELETE_AFTER_DAYS = 180; // a list nobody opened for this long

export function afterAnswer(step: number, correct: boolean): { step: number; waitDays: number | null } {
  const next = correct ? step + 1 : 0;
  return { step: next, waitDays: WAIT_DAYS[next] ?? null };
}

const DAY_MS = 86_400_000;
export const isToken = (raw: unknown): raw is string => typeof raw === 'string' && /^[a-f0-9]{64}$/.test(raw);
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

// The student's own date. Around the world the date differs from the UTC one by at most a day, so nothing else is accepted.
export function readDay(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const at = Date.parse(raw);
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== raw) return null;
  return Math.abs(at - Math.floor(Date.now() / DAY_MS) * DAY_MS) <= DAY_MS ? raw : null;
}

// Finds the list of this token and locks it for the rest of the transaction, so its requests run one after another.
export async function openList(client: PoolClient, token: unknown): Promise<number | null> {
  if (!isToken(token)) return null;
  const { rows } = await client.query<{ id: number }>(
    'UPDATE practice_lists SET last_used_at = clock_timestamp() WHERE token_hash = $1 RETURNING id', [sha256(token)]);
  return rows[0]?.id ?? null;
}

async function createList(client: PoolClient): Promise<{ id: number; token: string }> {
  // Old lists are dropped here, so no separate clean-up job is needed. One that is in use right now is left alone.
  await client.query(
    `DELETE FROM practice_lists WHERE id IN (SELECT id FROM practice_lists
      WHERE last_used_at < NOW() - make_interval(days => $1) FOR UPDATE SKIP LOCKED)`, [DELETE_AFTER_DAYS]);
  const token = randomBytes(32).toString('hex');
  const { rows } = await client.query<{ id: number }>('INSERT INTO practice_lists (token_hash) VALUES ($1) RETURNING id', [sha256(token)]);
  return { id: rows[0].id, token };
}

// What a student did not get right, wrong or unanswered, once it is over. Each query gives one row per such question, and a
// single row without a question when there was none; no row means it is not finished or not theirs.
export const SOURCES = {
  homework: `
    SELECT t.finished_at, q.id AS question_id
      FROM assignment_attempts t JOIN assignments a ON a.id = t.assignment_id
      LEFT JOIN questions q ON q.quiz_id = a.quiz_id
           AND NOT EXISTS (SELECT 1 FROM attempt_answers r WHERE r.attempt_id = t.id AND r.question_id = q.id AND r.is_correct)
     WHERE a.code = $1 AND t.resume_token_hash = $2 AND t.status = 'finished'`,
  // A game can stop early; questions after the current one were never asked.
  game: `
    SELECT gs.finished_at, q.id AS question_id
      FROM participants p JOIN game_sessions gs ON gs.id = p.session_id
      LEFT JOIN (SELECT id, quiz_id, ROW_NUMBER() OVER (PARTITION BY quiz_id ORDER BY question_order, id) - 1 AS place FROM questions) q
           ON q.quiz_id = gs.quiz_id AND q.place <= gs.current_question_index
           AND NOT EXISTS (SELECT 1 FROM responses r WHERE r.participant_id = p.id AND r.question_id = q.id AND r.is_correct)
     WHERE gs.pin = $1 AND p.resume_token_hash = $2 AND gs.status = 'game_finished'`,
};

// Adds the mistakes to the student's list, making one if needed. A question already on the list keeps its progress unless
// this mistake is newer than its last change. Null when the game or homework is not finished, or not theirs.
export async function collectMistakes(client: PoolClient, from: keyof typeof SOURCES, code: string, sourceToken: string, listToken: unknown, day: string) {
  const source = [code, sha256(sourceToken)];
  const { rows: [found] } = await client.query<{ rows: number; mistakes: number }>(
    `SELECT count(*)::int AS rows, count(question_id)::int AS mistakes FROM (${SOURCES[from]}) s`, source);
  if (!found.rows) return null;

  const listId = await openList(client, listToken);
  if (!found.mistakes) return { practiceToken: listId === null ? null : (listToken as string), mistakes: 0, added: 0 };
  const list = listId === null ? await createList(client) : { id: listId, token: listToken as string };
  const added = await client.query(
    `INSERT INTO practice_cards AS c (list_id, question_id, due_on)
     SELECT $3, s.question_id, $4::date FROM (${SOURCES[from]}) s WHERE s.question_id IS NOT NULL
     ON CONFLICT (list_id, question_id) DO UPDATE SET step = 0, due_on = EXCLUDED.due_on, changed_at = clock_timestamp()
      WHERE c.changed_at < (SELECT max(finished_at) FROM (${SOURCES[from]}) s)`,
    [...source, list.id, addDays(day, afterAnswer(0, false).waitDays!)]);
  return { practiceToken: list.token, mistakes: found.mistakes, added: added.rowCount ?? 0 };
}

// The list on this day, with the next question to answer. The question comes without its answer.
export async function practiceState(client: PoolClient, listId: number, day: string) {
  const { rows: [counts] } = await client.query(
    `SELECT count(*) FILTER (WHERE due_on <= $2)::int AS due, count(*) FILTER (WHERE step = 3)::int AS learned, count(*)::int AS total,
            (min(due_on) FILTER (WHERE due_on > $2))::text AS "nextDay" FROM practice_cards WHERE list_id = $1`, [listId, day]);
  const { rows: [next] } = await client.query(
    'SELECT due_on::text AS day, count(*)::int AS count FROM practice_cards WHERE list_id = $1 AND due_on = $2 GROUP BY due_on', [listId, counts.nextDay]);
  const { rows: [card] } = await client.query(
    `SELECT c.id, c.step, q.type, q.question_text AS text, q.options, q.image_id AS "imageId"
       FROM practice_cards c JOIN questions q ON q.id = c.question_id
      WHERE c.list_id = $1 AND c.due_on <= $2 ORDER BY c.due_on, c.id LIMIT 1`, [listId, day]);
  return { due: counts.due, learned: counts.learned, total: counts.total, next: next ?? null, card: card ?? null };
}

type Graded = {
  step: number; due: boolean; type: QuestionType; correct: boolean | null;
  correct_option_index: number | null; answer: (number | string)[] | null; explanation: string | null;
};

// Grades an answer and plans when the question comes back. The caller holds the list's lock, so of two taps the second one
// finds a question that is no longer due.
export async function answerCard(client: PoolClient, listId: number, cardId: number, given: string, day: string) {
  const { rows: [card] } = await client.query<Graded>(
    `SELECT c.step, COALESCE(c.due_on <= $3, false) AS due, q.type, q.correct_option_index, q.answer, q.explanation,
            grade_answer(q.type, q.correct_option_index, q.answer, q.options, $4::jsonb) AS correct
       FROM practice_cards c JOIN questions q ON q.id = c.question_id WHERE c.id = $1 AND c.list_id = $2`, [cardId, listId, day, given]);
  if (!card) return { refused: 404 as const };
  if (!card.due) return { status: 'not_due' as const, state: await practiceState(client, listId, day) };
  if (card.correct === null) return { refused: 400 as const };
  const { step, waitDays } = afterAnswer(card.step, card.correct);
  const nextDay = waitDays === null ? null : addDays(day, waitDays);
  await client.query('UPDATE practice_cards SET step = $2, due_on = $3, changed_at = clock_timestamp() WHERE id = $1', [cardId, step, nextDay]);
  return {
    status: 'accepted' as const, correct: card.correct, correctOptionIndex: card.correct_option_index, correctAnswer: card.answer,
    explanation: card.explanation, nextDay, state: await practiceState(client, listId, day),
  };
}
