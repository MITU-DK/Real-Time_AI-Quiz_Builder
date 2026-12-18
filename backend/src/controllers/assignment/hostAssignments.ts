import { randomInt } from 'node:crypto';
import { Request, Response } from 'express';
import pool from '../../db/pool';
import { logger } from '../../services/logger';
import { parseId } from '../../schemas/params';
import { shapePlayers, shapeQuestions } from '../../services/reportShape';

// Host side of homework mode. Every query is scoped to the signed-in host, so another host's assignment is a 404.

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_DEADLINE_MS = 90 * 24 * 60 * 60 * 1000;
const UNIQUE_VIOLATION = '23505';
const MAX_CODE_ATTEMPTS = 8;

const newCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
const fail = (res: Response, event: string, error: unknown) => {
  logger.error(event, { err: error });
  res.status(500).json({ error: 'Internal server error.' });
};

// POST /api/assignments { quizId, deadline }
export const createAssignment = async (req: Request, res: Response): Promise<void> => {
  const { quizId, deadline } = req.body ?? {};
  const when = typeof deadline === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(deadline) ? new Date(deadline) : null;
  if (!Number.isSafeInteger(quizId) || quizId <= 0) { res.status(400).json({ error: 'quizId is required.' }); return; }
  if (!when || Number.isNaN(when.getTime())) { res.status(400).json({ error: 'deadline must be an ISO date and time.' }); return; }
  const ahead = when.getTime() - Date.now();
  if (ahead <= 0 || ahead > MAX_DEADLINE_MS) { res.status(400).json({ error: 'The deadline must be in the future and within 90 days.' }); return; }

  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const { rows } = await pool.query(
          `INSERT INTO assignments (quiz_id, host_id, code, deadline)
           SELECT id, host_id, $3, $4 FROM quizzes WHERE id = $1 AND host_id = $2 AND archived_at IS NULL
              AND EXISTS (SELECT 1 FROM questions WHERE quiz_id = quizzes.id)
           RETURNING id, code, deadline`, [quizId, req.user!.userId, newCode(), when.toISOString()]);
        if (!rows.length) {
          const owned = await pool.query('SELECT 1 FROM quizzes WHERE id = $1 AND host_id = $2 AND archived_at IS NULL', [quizId, req.user!.userId]);
          if (owned.rowCount) res.status(400).json({ error: 'This quiz has no questions to assign.' });
          else res.status(404).json({ error: 'Quiz not found.' });
          return;
        }
        res.status(201).json({ id: rows[0].id, code: rows[0].code, deadline: rows[0].deadline });
        return;
      } catch (error) {
        if ((error as { code?: string }).code !== UNIQUE_VIOLATION || attempt >= MAX_CODE_ATTEMPTS) throw error;
      }
    }
  } catch (error) { fail(res, 'assignment_create_failed', error); }
};

// GET /api/assignments — newest first
export const listAssignments = async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await pool.query(
      `SELECT a.id, a.code, qz.title AS "quizTitle", a.deadline, a.deadline > clock_timestamp() AS open,
              (SELECT count(*)::int FROM assignment_attempts t WHERE t.assignment_id = a.id) AS attempts,
              (SELECT count(*)::int FROM assignment_attempts t WHERE t.assignment_id = a.id AND t.status = 'finished') AS finished
         FROM assignments a JOIN quizzes qz ON qz.id = a.quiz_id
        WHERE a.host_id = $1 ORDER BY a.id DESC LIMIT 100`, [req.user!.userId]);
    res.status(200).json({ assignments: rows });
  } catch (error) { fail(res, 'assignment_list_failed', error); }
};

const ownedAssignment = async (req: Request, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) { res.status(400).json({ error: 'Invalid assignment ID.' }); return null; }
  const { rows } = await pool.query(
    `SELECT a.id, a.code, a.deadline, a.deadline > clock_timestamp() AS open, qz.title AS "quizTitle",
            (SELECT count(*)::int FROM questions q WHERE q.quiz_id = a.quiz_id) AS total
       FROM assignments a JOIN quizzes qz ON qz.id = a.quiz_id WHERE a.id = $1 AND a.host_id = $2`, [id, req.user!.userId]);
  if (!rows.length) { res.status(404).json({ error: 'Assignment not found.' }); return null; }
  return rows[0] as { id: number; code: string; deadline: string; open: boolean; quizTitle: string; total: number };
};

// Rank by score, then the earlier finish (an unfinished attempt ranks after a finished one at equal score).
const RANKED_ATTEMPTS = `
  SELECT t.id, t.nickname, t.score, t.status,
         ROW_NUMBER() OVER (ORDER BY t.score DESC, t.finished_at NULLS LAST, t.id)::int AS rank,
         (SELECT count(*)::int FROM attempt_answers x WHERE x.attempt_id = t.id) AS answered,
         (SELECT count(*)::int FROM attempt_answers x WHERE x.attempt_id = t.id AND x.is_correct) AS correct
    FROM assignment_attempts t WHERE t.assignment_id = $1`;

// GET /api/assignments/:id/submissions
export const getSubmissions = async (req: Request, res: Response): Promise<void> => {
  try {
    const assignment = await ownedAssignment(req, res);
    if (!assignment) return;
    const { rows } = await pool.query(`${RANKED_ATTEMPTS} ORDER BY rank`, [assignment.id]);
    res.status(200).json({
      assignment: { id: assignment.id, code: assignment.code, quizTitle: assignment.quizTitle, deadline: assignment.deadline, open: assignment.open },
      submissions: rows.map(r => ({ rank: r.rank, nickname: r.nickname, score: r.score, answered: r.answered, total: assignment.total, status: r.status })),
    });
  } catch (error) { fail(res, 'assignment_submissions_failed', error); }
};

// GET /api/assignments/:id/report — the same plain counts as a live game's report
export const getAssignmentReport = async (req: Request, res: Response): Promise<void> => {
  try {
    const assignment = await ownedAssignment(req, res);
    if (!assignment) return;
    const [questions, players] = await Promise.all([
      pool.query(
        `SELECT q.id, q.question_order, q.question_text, q.options, q.correct_option_index,
                COUNT(x.id)::int AS answered,
                (COUNT(*) FILTER (WHERE x.is_correct))::int AS correct,
                ROUND(AVG(x.response_time_ms))::int AS average_time_ms,
                (COUNT(*) FILTER (WHERE x.selected_option_index = 0))::int AS c0,
                (COUNT(*) FILTER (WHERE x.selected_option_index = 1))::int AS c1,
                (COUNT(*) FILTER (WHERE x.selected_option_index = 2))::int AS c2,
                (COUNT(*) FILTER (WHERE x.selected_option_index = 3))::int AS c3
           FROM assignments a
           JOIN questions q ON q.quiz_id = a.quiz_id
           LEFT JOIN assignment_attempts t ON t.assignment_id = a.id
           LEFT JOIN attempt_answers x ON x.attempt_id = t.id AND x.question_id = q.id
          WHERE a.id = $1 GROUP BY q.id ORDER BY q.question_order, q.id`, [assignment.id]),
      pool.query(`SELECT id, nickname, score, rank AS final_rank, answered, correct FROM (${RANKED_ATTEMPTS}) r ORDER BY rank`, [assignment.id]),
    ]);
    res.status(200).json({ code: assignment.code, questions: shapeQuestions(questions.rows), players: shapePlayers(players.rows) });
  } catch (error) { fail(res, 'assignment_report_failed', error); }
};
