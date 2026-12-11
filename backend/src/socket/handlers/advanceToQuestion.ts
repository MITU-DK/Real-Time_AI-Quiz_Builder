import pool from '../../db/pool';
import { GameNamespace } from '../../types';

export async function advanceToQuestion(namespace: GameNamespace, pin: string, sessionId: number, index: number) {
  const result = await pool.query(
    `UPDATE game_sessions gs SET phase = 'question',
       due_at = date_trunc('milliseconds', clock_timestamp()) + q.time_limit_seconds * interval '1 second'
     FROM questions q WHERE gs.id = $1 AND gs.current_question_index = $2
       AND gs.phase IN ('countdown','results') AND gs.status = 'in_progress'
       AND q.quiz_id = gs.quiz_id AND q.question_order = $2
     RETURNING q.question_text, q.options, q.time_limit_seconds, q.points, gs.due_at,
       (SELECT COUNT(*)::int FROM participants WHERE session_id = gs.id) AS players`, [sessionId, index]
  );
  const q = result.rows[0];
  if (q) namespace.to(pin).emit('question_start', {
    playerCount: q.players, questionIndex: index, questionText: q.question_text, options: q.options,
    timeLimitSeconds: q.time_limit_seconds, points: q.points, tDeadline: q.due_at.getTime(),
  });
}
