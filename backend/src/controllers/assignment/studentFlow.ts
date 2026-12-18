import { createHash, randomBytes } from 'node:crypto';
import { Request, Response } from 'express';
import { PoolClient } from 'pg';
import pool from '../../db/pool';
import { logger } from '../../services/logger';
import { fitsAnAnswer, QuestionType } from '../../schemas/quizValidation';
import { increment } from '../../services/metrics';

// Student side of homework mode. No account: a student is identified by an attempt token handed out when they
// start (only its SHA-256 is stored). The server owns the clock: a question's start time is stamped the first
// time it is served and never reset, an answer after the limit is refused, and scoring matches live games.

export const CODE_PATTERN = /^[A-Z2-9]{8}$/;
const UNIQUE_VIOLATION = '23505';

type QuestionRow = { id: number; type: QuestionType; image_id: string | null; question_text: string; options: string[]; correct_option_index: number | null; answer: (number | string)[] | null; time_limit_seconds: number; points: number };
type Attempt = { id: number; nickname: string; score: number; status: 'in_progress' | 'finished'; index: number; elapsedMs: number | null };

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const normalCode = (raw: unknown) => (typeof raw === 'string' ? raw.toUpperCase() : '');

async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const questionsOf = async (client: PoolClient, assignmentId: number): Promise<QuestionRow[]> =>
  (await client.query(
    `SELECT q.id, q.type, q.image_id, q.question_text, q.options, q.correct_option_index, q.answer, q.time_limit_seconds, q.points
       FROM assignments a JOIN questions q ON q.quiz_id = a.quiz_id
      WHERE a.id = $1 ORDER BY q.question_order, q.id`, [assignmentId])).rows;

// Brings an attempt up to date under its row lock: questions whose time ran out are skipped (no answer is stored
// for them), the attempt finishes after the last question, and the next question is stamped as started.
async function settle(client: PoolClient, attemptId: number, questions: QuestionRow[]): Promise<Attempt> {
  for (;;) {
    const { rows: [row] } = await client.query(
      `SELECT id, nickname, score, status, current_question_index AS index,
              FLOOR(EXTRACT(EPOCH FROM clock_timestamp() - question_started_at) * 1000)::int AS "elapsedMs"
         FROM assignment_attempts WHERE id = $1`, [attemptId]);
    if (row.status === 'finished') return row;
    if (row.elapsedMs === null) {
      await client.query('UPDATE assignment_attempts SET question_started_at = clock_timestamp() WHERE id = $1', [attemptId]);
      return { ...row, elapsedMs: 0 };
    }
    if (row.elapsedMs < questions[row.index].time_limit_seconds * 1000) return row;
    await moveOn(client, attemptId, row.index + 1, questions.length);
  }
}

const moveOn = (client: PoolClient, attemptId: number, nextIndex: number, total: number) => client.query(
  `UPDATE assignment_attempts
      SET current_question_index = $2::int, question_started_at = NULL,
          status = CASE WHEN $2::int >= $3::int THEN 'finished' ELSE status END,
          finished_at = CASE WHEN $2::int >= $3::int THEN clock_timestamp() ELSE finished_at END
    WHERE id = $1`, [attemptId, nextIndex, total]);

async function stateOf(client: PoolClient, attempt: Attempt, questions: QuestionRow[]) {
  const answered = (await client.query('SELECT count(*)::int AS n FROM attempt_answers WHERE attempt_id = $1', [attempt.id])).rows[0].n;
  const base = { nickname: attempt.nickname, score: attempt.score, answered, total: questions.length };
  if (attempt.status === 'finished') return { ...base, phase: 'finished' as const };
  const q = questions[attempt.index];
  return {
    ...base, phase: 'question' as const,
    question: {
      index: attempt.index, type: q.type, imageId: q.image_id, text: q.question_text, options: q.options, timeLimitSeconds: q.time_limit_seconds,
      msLeft: Math.max(0, q.time_limit_seconds * 1000 - (attempt.elapsedMs ?? 0)),
    },
  };
}

// The attempt this request is for, locked for the rest of the transaction; null when the token does not match.
async function lockAttempt(client: PoolClient, code: string, token: unknown): Promise<{ attemptId: number; assignmentId: number } | null> {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  const { rows } = await client.query(
    `SELECT t.id AS "attemptId", a.id AS "assignmentId"
       FROM assignment_attempts t JOIN assignments a ON a.id = t.assignment_id
      WHERE a.code = $1 AND t.resume_token_hash = $2 FOR UPDATE OF t`, [code, sha256(token)]);
  return rows[0] ?? null;
}

const fail = (error: unknown, res: Response, event: string) => {
  logger.error(event, { err: error });
  res.status(500).json({ error: 'Internal server error.' });
};

// GET /api/a/:code — what a student sees before entering a name.
export const getAssignmentInfo = async (req: Request, res: Response): Promise<void> => {
  const code = normalCode(req.params.code);
  if (!CODE_PATTERN.test(code)) { res.status(404).json({ error: 'Assignment not found.' }); return; }
  try {
    const { rows } = await pool.query(
      `SELECT qz.title, a.deadline, a.deadline > clock_timestamp() AS open,
              (SELECT count(*)::int FROM questions q WHERE q.quiz_id = a.quiz_id) AS "questionCount"
         FROM assignments a JOIN quizzes qz ON qz.id = a.quiz_id WHERE a.code = $1`, [code]);
    if (!rows.length) { res.status(404).json({ error: 'Assignment not found.' }); return; }
    res.status(200).json(rows[0]);
  } catch (error) { fail(error, res, 'assignment_info_failed'); }
};

// POST /api/a/:code/start { nickname }
export const startAttempt = async (req: Request, res: Response): Promise<void> => {
  const code = normalCode(req.params.code);
  const raw = req.body?.nickname;
  const nickname = typeof raw === 'string' ? raw.trim() : '';
  if (nickname.length < 1 || nickname.length > 50) { res.status(400).json({ error: 'Enter a name of 1–50 characters.' }); return; }
  if (!CODE_PATTERN.test(code)) { res.status(404).json({ error: 'Assignment not found.' }); return; }

  try {
    const result = await inTransaction(async client => {
      const { rows: [assignment] } = await client.query(
        'SELECT id, deadline > clock_timestamp() AS open FROM assignments WHERE code = $1', [code]);
      if (!assignment) return { status: 404 as const };
      if (!assignment.open) return { status: 410 as const };
      const questions = await questionsOf(client, assignment.id);
      if (!questions.length) return { status: 404 as const };
      const attemptToken = randomBytes(32).toString('hex');
      let attemptId: number;
      try {
        attemptId = (await client.query(
          'INSERT INTO assignment_attempts (assignment_id, nickname, resume_token_hash) VALUES ($1, $2, $3) RETURNING id',
          [assignment.id, nickname, sha256(attemptToken)])).rows[0].id;
      } catch (error) {
        if ((error as { code?: string }).code === UNIQUE_VIOLATION) return { status: 409 as const };
        throw error;
      }
      const attempt = await settle(client, attemptId, questions);
      return { status: 201 as const, attemptToken, state: await stateOf(client, attempt, questions) };
    });
    if (result.status === 404) res.status(404).json({ error: 'Assignment not found.' });
    else if (result.status === 410) res.status(410).json({ error: 'This assignment is closed. The deadline has passed.' });
    else if (result.status === 409) res.status(409).json({ error: 'That name is already taken. Please pick another name.' });
    else { increment('homework.attempts_started'); res.status(201).json({ attemptToken: result.attemptToken, state: result.state }); }
  } catch (error) { fail(error, res, 'assignment_start_failed'); }
};

// GET /api/a/:code/attempt — the student's current state (also how a refresh resumes).
export const getAttempt = async (req: Request, res: Response): Promise<void> => {
  const code = normalCode(req.params.code);
  try {
    const state = await inTransaction(async client => {
      const found = CODE_PATTERN.test(code) ? await lockAttempt(client, code, req.header('x-attempt-token')) : null;
      if (!found) return null;
      const questions = await questionsOf(client, found.assignmentId);
      return stateOf(client, await settle(client, found.attemptId, questions), questions);
    });
    if (!state) { res.status(401).json({ error: 'Start the assignment first.' }); return; }
    res.status(200).json(state);
  } catch (error) { fail(error, res, 'assignment_state_failed'); }
};

// POST /api/a/:code/answer { questionIndex, selectedOptionIndex } or { questionIndex, answer }
export const submitAnswer = async (req: Request, res: Response): Promise<void> => {
  const code = normalCode(req.params.code);
  const { questionIndex, selectedOptionIndex, answer } = req.body ?? {};
  if (!Number.isInteger(questionIndex) || questionIndex < 0 || !fitsAnAnswer({ selectedOptionIndex, answer })) {
    res.status(400).json({ error: 'Send questionIndex and either a selectedOptionIndex from 0 to 3 or an answer.' }); return;
  }
  try {
    const result = await inTransaction(async client => {
      const found = CODE_PATTERN.test(code) ? await lockAttempt(client, code, req.header('x-attempt-token')) : null;
      if (!found) return null;
      const questions = await questionsOf(client, found.assignmentId);
      let attempt = await settle(client, found.attemptId, questions);
      const reply = async (extra: object) => ({ ...extra, state: await stateOf(client, attempt, questions) });

      if (questionIndex > attempt.index) return reply({ status: 'wrong_question' });
      if (questionIndex < attempt.index) {
        // Already answered, or its time ran out while the student was thinking.
        const stored = await client.query(
          'SELECT 1 FROM attempt_answers WHERE attempt_id = $1 AND question_id = $2', [attempt.id, questions[questionIndex].id]);
        if (!stored.rowCount) increment('homework.late_answers');
        return reply({ status: stored.rowCount ? 'duplicate' : 'late', ...(stored.rowCount ? {} : { pointsAwarded: 0 }) });
      }

      const question = questions[attempt.index];
      const given = JSON.stringify(answer ?? selectedOptionIndex);
      const { rows: [{ correct }] } = await client.query<{ correct: boolean | null }>(
        'SELECT grade_answer(type, correct_option_index, answer, options, $2::jsonb) AS correct FROM questions WHERE id = $1', [question.id, given]);
      if (correct === null) return { misfit: true as const };
      const elapsed = attempt.elapsedMs ?? 0;
      // The same rule as live games: full points at once, half the points at the limit.
      const pointsAwarded = correct ? Math.floor(question.points * (1 - elapsed / (2000 * question.time_limit_seconds))) : 0;
      await client.query(
        `INSERT INTO attempt_answers (attempt_id, question_id, selected_option_index, given, is_correct, response_time_ms, points_awarded)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
        [attempt.id, question.id, selectedOptionIndex ?? null, answer === undefined ? null : given, correct, elapsed, pointsAwarded]);
      await client.query('UPDATE assignment_attempts SET score = score + $2 WHERE id = $1', [attempt.id, pointsAwarded]);
      await moveOn(client, attempt.id, attempt.index + 1, questions.length);
      attempt = await settle(client, attempt.id, questions);
      return reply({ status: 'accepted', correct, correctOptionIndex: question.correct_option_index, correctAnswer: question.answer, pointsAwarded });
    });
    if (!result) { res.status(401).json({ error: 'Start the assignment first.' }); return; }
    if ('misfit' in result) { res.status(400).json({ error: 'That answer does not fit this question.' }); return; }
    res.status(200).json(result);
  } catch (error) { fail(error, res, 'assignment_answer_failed'); }
};
