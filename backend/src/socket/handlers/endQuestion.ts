import pool from '../../db/pool';
import { GameNamespace, LeaderboardEntry } from '../../types';
import { teamsFor } from '../../services/standings';

export async function closeRound(sessionId: number, index: number) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // This update waits for pending response inserts holding a shared row lock.
    // Only one caller can move the session beyond this question.
    const claimed = await client.query(
      `UPDATE game_sessions SET current_question_index = current_question_index + 1,
         phase = 'results', due_at = clock_timestamp() + interval '5 seconds'
       WHERE id = $1 AND status = 'in_progress' AND phase = 'question' AND current_question_index = $2
       RETURNING quiz_id, team_count, NOT EXISTS (SELECT 1 FROM questions q WHERE q.quiz_id = game_sessions.quiz_id AND q.question_order > $2) AS last`, [sessionId, index]
    );
    if (!claimed.rowCount) {
      await client.query('ROLLBACK');
      return;
    }
    const question = await client.query<{ id: number; correct_option_index: number | null; answer: (number | string)[] | null; explanation: string | null }>(
      `SELECT id, correct_option_index, answer, explanation FROM questions WHERE quiz_id = $1
       ORDER BY question_order LIMIT 1 OFFSET $2`, [claimed.rows[0].quiz_id, index]
    );
    const correctOptionIndex = question.rows[0].correct_option_index;
    const standings = await client.query<LeaderboardEntry>(
      `SELECT p.id AS "playerId", p.nickname, COALESCE(SUM(r.points_awarded), 0)::int AS score,
              COALESCE(MAX(r.streak) FILTER (WHERE r.question_id = $2), 0)::int AS streak,
              COALESCE(MAX(r.streak_bonus) FILTER (WHERE r.question_id = $2), 0)::int AS bonus,
              p.team_index AS "teamIndex"
       FROM participants p LEFT JOIN responses r
         ON r.participant_id = p.id AND r.session_id = p.session_id
       WHERE p.session_id = $1 GROUP BY p.id
       ORDER BY score DESC, p.id::text COLLATE "C" DESC`, [sessionId, question.rows[0].id]
    );
    if (claimed.rows[0].last) {
      const rows = standings.rows;
      await client.query(
        `UPDATE participants p SET score = ranks.score, final_rank = ranks.position
         FROM unnest($2::int[], $3::int[]) WITH ORDINALITY AS ranks(id, score, position)
         WHERE p.session_id = $1 AND p.id = ranks.id`,
        [sessionId, rows.map(row => row.playerId), rows.map(row => row.score)]
      );
      await client.query(
        "UPDATE game_sessions SET status = 'game_finished', phase = 'final', finished_at = NOW() WHERE id = $1",
        [sessionId]
      );
    }
    await client.query('COMMIT');
    return { correctOptionIndex, correctAnswer: question.rows[0].answer, explanation: question.rows[0].explanation, leaderboard: standings.rows, teams: teamsFor(standings.rows, claimed.rows[0].team_count) };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function endQuestion(namespace: GameNamespace, pin: string, sessionId: number, index: number) {
  const result = await closeRound(sessionId, index);
  if (result) namespace.to(pin).emit('question_end', { questionIndex: index, ...result });
}
