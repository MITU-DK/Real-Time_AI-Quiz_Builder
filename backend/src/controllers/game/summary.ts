import { Request, Response } from 'express';
import pool from '../../db/pool';
import { redis } from '../../config/redis';
import { logger } from '../../services/logger';
import { takeAiWork } from '../../services/aiQuota';
import { isPin } from '../../schemas/params';
import { questionCounts } from '../../services/reportQueries';
import { buildSummaryInput, summariseWeakSpots } from '../../services/weakSpots';

const LOCK_SECONDS = 60; // one summary at a time per game; also expires by itself if the process dies mid-call

// POST /api/game/:pin/summary   body: { regenerate?: boolean }
// Three bullets on what the class struggled with, written by the AI from per-question counts and question text only.
// The first request writes and stores them; later requests return the stored ones until `regenerate` is true.
export const summariseGame = async (req: Request, res: Response): Promise<void> => {
  const { pin } = req.params;
  const regenerate = req.body?.regenerate;
  if (!isPin(pin) || (regenerate !== undefined && typeof regenerate !== 'boolean')) {
    res.status(400).json({ error: 'Invalid request.' });
    return;
  }

  const session = await pool.query(
    'SELECT id, status, weak_spots_summary, weak_spots_at FROM game_sessions WHERE pin = $1 AND host_id = $2 LIMIT 1', [pin, req.user!.userId]);
  if (session.rows.length === 0) { res.status(404).json({ error: 'Game session not found.' }); return; }
  const { id: sessionId, status, weak_spots_summary: stored, weak_spots_at: storedAt } = session.rows[0];
  if (status !== 'game_finished') { res.status(409).json({ error: 'Game has not finished yet.' }); return; }
  if (stored && !regenerate) { res.status(200).json({ bullets: stored, generatedAt: storedAt, cached: true }); return; }

  const counts = await questionCounts(sessionId);
  if (counts.rows.every(row => row.answered === 0)) {
    res.status(422).json({ error: 'Nobody answered any question, so there is nothing to summarise.' });
    return;
  }

  const lock = `summary:${sessionId}`;
  if (!(await redis.set(lock, '1', 'EX', LOCK_SECONDS, 'NX'))) {
    res.status(409).json({ error: 'A summary is already being written. Wait a moment.' });
    return;
  }
  const allowance = await takeAiWork(req.user!.userId, 'summary');
  if (!allowance.ok) {
    await redis.del(lock).catch(() => undefined);
    res.status(429).json({ error: allowance.message });
    return;
  }
  try {
    const bullets = await summariseWeakSpots(buildSummaryInput(counts.rows));
    const saved = await pool.query(
      'UPDATE game_sessions SET weak_spots_summary = $2::jsonb, weak_spots_at = NOW() WHERE id = $1 RETURNING weak_spots_at',
      [sessionId, JSON.stringify(bullets)]);
    res.status(200).json({ bullets, generatedAt: saved.rows[0].weak_spots_at, cached: false });
  } catch (error) {
    // The provider's message stays in the log; the earlier summary, if any, is untouched.
    logger.error('weak_spots_summary_failed', { err: error });
    await allowance.giveBack(); // nothing came of it, so it does not count
    res.status(502).json({ error: 'The summary could not be written. Please try again.' });
  } finally {
    await redis.del(lock).catch(() => undefined);
  }
};
