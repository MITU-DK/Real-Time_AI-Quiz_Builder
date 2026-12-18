import pool from '../../db/pool';
import { GameNamespace } from '../../types';
import { logger } from '../../services/logger';

export async function advanceToQuestion(namespace: GameNamespace, pin: string, sessionId: number, index: number) {
  const result = await pool.query(
    `UPDATE game_sessions gs SET phase = 'question',
       due_at = date_trunc('milliseconds', clock_timestamp()) + q.time_limit_seconds * interval '1 second'
     FROM questions q WHERE gs.id = $1 AND gs.current_question_index = $2
       AND gs.phase IN ('countdown','results') AND gs.status = 'in_progress'
       AND q.quiz_id = gs.quiz_id AND q.question_order = $2
     RETURNING q.type, q.image_id, q.question_text, q.options, q.time_limit_seconds, q.points, gs.due_at,
       (SELECT COUNT(*)::int FROM participants WHERE session_id = gs.id) AS players`, [sessionId, index]
  );
  const q = result.rows[0];
  if (!q) { await finishIfNoQuestion(sessionId, index); return; }
  namespace.to(pin).emit('question_start', {
    playerCount: q.players, questionIndex: index, questionText: q.question_text, type: q.type, imageId: q.image_id, options: q.options,
    timeLimitSeconds: q.time_limit_seconds, points: q.points, tDeadline: q.due_at.getTime(),
  });
}

// If nothing matched, usually another instance already moved the session on, which needs no action. But a session can
// also be stranded: waiting to start a question that does not exist (a legacy game, or a quiz that lost a question). Left
// alone, it stays due and the scheduler retries it every 100 ms for ever. Such a game is ended from the answers it has.
async function finishIfNoQuestion(sessionId: number, index: number) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ended = await client.query(
      `UPDATE game_sessions SET status = 'game_finished', phase = 'final', finished_at = NOW(), due_at = clock_timestamp()
       WHERE id = $1 AND status = 'in_progress' AND phase IN ('countdown','results') AND current_question_index = $2
         AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.quiz_id = game_sessions.quiz_id AND q.question_order = $2)`,
      [sessionId, index]);
    if (!ended.rowCount) { await client.query('ROLLBACK'); return; }
    await client.query(
      `UPDATE participants p SET score = r.score, final_rank = r.position
       FROM (SELECT x.id, COALESCE(SUM(resp.points_awarded), 0)::int AS score,
                    ROW_NUMBER() OVER (ORDER BY COALESCE(SUM(resp.points_awarded), 0) DESC, x.id::text COLLATE "C" DESC)::int AS position
             FROM participants x LEFT JOIN responses resp ON resp.participant_id = x.id AND resp.session_id = x.session_id
             WHERE x.session_id = $1 GROUP BY x.id) r
       WHERE p.id = r.id`, [sessionId]);
    await client.query('COMMIT');
    logger.warn('stranded_game_finished', { sessionId, questionIndex: index });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
