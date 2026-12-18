import { logger } from '../../services/logger';
import { Request, Response } from 'express';
import pool from '../../db/pool';
import { isPin } from '../../schemas/params';
import { shapePlayers, shapeQuestions } from '../../services/reportShape';
import { questionCounts } from '../../services/reportQueries';

// GET /api/game/:pin/report
//
// Plain counts about a finished game, for its host only: how many answered each question, how many were right,
// how long the answers took on average, how often each option was chosen, and each player's correct answers.
// Nothing is estimated or modelled; every number is a count or a simple average of stored answers.
export const getGameReport = async (req: Request, res: Response): Promise<void> => {
  const { pin } = req.params;
  if (!isPin(pin)) { res.status(400).json({ error: 'Invalid game PIN.' }); return; }

  try {
    const session = await pool.query(
      'SELECT id, status, weak_spots_summary, weak_spots_at FROM game_sessions WHERE pin = $1 AND host_id = $2 LIMIT 1', [pin, req.user!.userId]);
    if (session.rows.length === 0) { res.status(404).json({ error: 'Game session not found.' }); return; }
    if (session.rows[0].status !== 'game_finished') { res.status(409).json({ error: 'Game has not finished yet.' }); return; }
    const sessionId = session.rows[0].id;

    const [questions, players] = await Promise.all([
      questionCounts(sessionId),
      pool.query(
        `SELECT p.id, p.nickname, p.score, p.final_rank,
                COUNT(r.id)::int AS answered,
                (COUNT(*) FILTER (WHERE r.is_correct))::int AS correct
           FROM participants p LEFT JOIN responses r ON r.participant_id = p.id
          WHERE p.session_id = $1
          GROUP BY p.id ORDER BY p.final_rank NULLS LAST, p.id`, [sessionId]),
    ]);

    // The AI summary written earlier for this game (see POST /api/game/:pin/summary), or null if there is none yet.
    const { weak_spots_summary: bullets, weak_spots_at: generatedAt } = session.rows[0];
    res.status(200).json({
      pin, questions: shapeQuestions(questions.rows), players: shapePlayers(players.rows),
      summary: bullets ? { bullets, generatedAt } : null,
    });
  } catch (error) {
    logger.error('game_report_failed', { err: error });
    res.status(500).json({ error: 'Failed to build the game report.' });
  }
};
