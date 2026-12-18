import { Request, Response } from 'express';
import pool from '../db/pool';
import { copyQuiz } from './quiz/copyQuiz';
import { libraryPage, MAX_SEARCH, PREVIEW, readCursor, searchWords, writeCursor } from '../services/library';
import { parseId } from '../schemas/params';
import { validDifficulty } from '../schemas/quizValidation';

const DEFAULT_PAGE = 24, MAX_PAGE = 48;
const NOT_FOUND = 'This quiz is not in the library. Its author may have taken it back.';

// GET /api/library?q=&difficulty=&limit=&cursor= — public
export const browseLibrary = async (req: Request, res: Response): Promise<void> => {
  const { q = '', difficulty, limit: rawLimit, cursor: rawCursor } = req.query;
  const limit = rawLimit === undefined ? DEFAULT_PAGE : Number(rawLimit);
  const cursor = typeof rawCursor === 'string' ? readCursor(rawCursor) : null;
  if (typeof q !== 'string' || q.length > MAX_SEARCH || (difficulty !== undefined && !validDifficulty(difficulty)) ||
      !Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE || (rawCursor !== undefined && !cursor)) {
    res.status(400).json({ error: 'Invalid search.' });
    return;
  }
  const words = searchWords(q);
  if (q.trim() && !words.length) { res.json({ quizzes: [], nextCursor: null }); return; } // only punctuation
  const { text, values } = libraryPage({ words, difficulty: (difficulty as string | undefined) ?? null, limit, cursor });
  const { rows } = await pool.query(text, values);
  const page = rows.slice(0, limit);
  res.json({ quizzes: page.map(({ tier: _tier, ...quiz }) => quiz), nextCursor: rows.length > limit ? writeCursor(page[limit - 1]) : null });
};

// GET /api/library/:id — public, without answers
export const previewQuiz = async (req: Request, res: Response): Promise<void> => {
  const id = parseId(req.params.id);
  const found = id === null ? null : await pool.query(PREVIEW, [id]);
  if (!found?.rowCount) { res.status(404).json({ error: NOT_FOUND }); return; }
  res.json(found.rows[0]);
};

// POST /api/library/:id/copy — into the signed-in teacher's own quizzes, with the answers
export const copyFromLibrary = async (req: Request, res: Response): Promise<void> => {
  const id = parseId(req.params.id);
  const quiz = id === null ? null : await copyQuiz(id, req.user!.userId, 'library');
  if (!quiz) { res.status(404).json({ error: NOT_FOUND }); return; }
  res.status(201).json({ quiz });
};

// PUT /api/quizzes/:id/publication {published} — the owner publishes a quiz or takes it back
export const setPublication = async (req: Request, res: Response): Promise<void> => {
  const id = parseId(req.params.id);
  const published = req.body?.published;
  if (id === null || typeof published !== 'boolean') { res.status(400).json({ error: 'Say whether the quiz is published.' }); return; }
  const changed = await pool.query(
    `UPDATE quizzes SET published_at = CASE WHEN $3 THEN COALESCE(published_at, date_trunc('milliseconds', clock_timestamp())) END
      WHERE id = $1 AND host_id = $2 AND archived_at IS NULL RETURNING published_at`, [id, req.user!.userId, published]);
  if (!changed.rowCount) { res.status(404).json({ error: 'Quiz not found.' }); return; }
  res.json(changed.rows[0]);
};
