import pool from '../../db/pool';
import { GameNamespace } from '../../types';
import { announce } from '../../services/audience';
import { startHeist } from '../../services/heist';
import { readStandings, storeFinalRanks, teamsFor } from '../../services/standings';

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
       RETURNING quiz_id, team_count, mode, NOT EXISTS (SELECT 1 FROM questions q WHERE q.quiz_id = game_sessions.quiz_id AND q.question_order > $2) AS last`, [sessionId, index]
    );
    if (!claimed.rowCount) {
      await client.query('ROLLBACK');
      return;
    }
    const question = await client.query<{ id: number; points: number; correct_option_index: number | null; answer: (number | string)[] | null; explanation: string | null }>(
      `SELECT id, points, correct_option_index, answer, explanation FROM questions WHERE quiz_id = $1
       ORDER BY question_order LIMIT 1 OFFSET $2`, [claimed.rows[0].quiz_id, index]
    );
    const correctOptionIndex = question.rows[0].correct_option_index;
    const leaderboard = await readStandings(client, sessionId, question.rows[0].id);
    // In a heist the chests come before the standings are final, so the game is finished when the heist ends instead.
    const heist = claimed.rows[0].mode === 'heist' ? await startHeist(client, sessionId, question.rows[0]) : null;
    if (claimed.rows[0].last && !heist) {
      await storeFinalRanks(client, sessionId);
      await client.query(
        "UPDATE game_sessions SET status = 'game_finished', phase = 'final', finished_at = NOW() WHERE id = $1",
        [sessionId]
      );
    }
    await client.query('COMMIT');
    return { correctOptionIndex, correctAnswer: question.rows[0].answer, explanation: question.rows[0].explanation, leaderboard, teams: teamsFor(leaderboard, claimed.rows[0].team_count), heist };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function endQuestion(namespace: GameNamespace, pin: string, sessionId: number, index: number) {
  const result = await closeRound(sessionId, index);
  if (result) announce(namespace, pin, 'question_end', { questionIndex: index, ...result });
}
