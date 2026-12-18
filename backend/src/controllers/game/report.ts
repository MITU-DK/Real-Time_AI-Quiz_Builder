import { logger } from '../../services/logger';
import { Request, Response } from 'express';
import pool from '../../db/pool';
import { isPin } from '../../schemas/params';
import { shapePlayers, shapeQuestions } from '../../services/reportShape';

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
      'SELECT id, status FROM game_sessions WHERE pin = $1 AND host_id = $2 LIMIT 1', [pin, req.user!.userId]);
    if (session.rows.length === 0) { res.status(404).json({ error: 'Game session not found.' }); return; }
    if (session.rows[0].status !== 'game_finished') { res.status(409).json({ error: 'Game has not finished yet.' }); return; }
    const sessionId = session.rows[0].id;

    const [questions, players] = await Promise.all([
      pool.query(
        `SELECT q.id, q.question_order, q.question_text, q.options, q.correct_option_index,
                COUNT(r.id)::int AS answered,
                (COUNT(*) FILTER (WHERE r.is_correct))::int AS correct,
                ROUND(AVG(r.response_time_ms))::int AS average_time_ms,
                (COUNT(*) FILTER (WHERE r.selected_option_index = 0))::int AS c0,
                (COUNT(*) FILTER (WHERE r.selected_option_index = 1))::int AS c1,
                (COUNT(*) FILTER (WHERE r.selected_option_index = 2))::int AS c2,
                (COUNT(*) FILTER (WHERE r.selected_option_index = 3))::int AS c3
           FROM questions q
           JOIN game_sessions s ON s.quiz_id = q.quiz_id AND s.id = $1
           LEFT JOIN responses r ON r.question_id = q.id AND r.session_id = $1
          GROUP BY q.id ORDER BY q.question_order, q.id`, [sessionId]),
      pool.query(
        `SELECT p.id, p.nickname, p.score, p.final_rank,
                COUNT(r.id)::int AS answered,
                (COUNT(*) FILTER (WHERE r.is_correct))::int AS correct
           FROM participants p LEFT JOIN responses r ON r.participant_id = p.id
          WHERE p.session_id = $1
          GROUP BY p.id ORDER BY p.final_rank NULLS LAST, p.id`, [sessionId]),
    ]);

    res.status(200).json({ pin, questions: shapeQuestions(questions.rows), players: shapePlayers(players.rows) });
  } catch (error) {
    logger.error('game_report_failed', { err: error });
    res.status(500).json({ error: 'Failed to build the game report.' });
  }
};
