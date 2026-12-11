import pool from '../../db/pool';
import { GameNamespace, GameSocket } from '../../types';
import { endQuestion } from './endQuestion';

export function handleSubmitAnswer(namespace: GameNamespace, socket: GameSocket) {
  socket.on('submit_answer', async (payload, acknowledge) => {
    const membership = socket.data.playerSession;
    if (!membership || membership.pin !== payload?.pin) {
      socket.emit('error', 'You are not registered in this game.');
      return;
    }
    const { sessionId, playerId, pin } = membership;
    const { questionIndex, selectedOptionIndex } = payload;
    if (!Number.isInteger(selectedOptionIndex) || selectedOptionIndex < 0 || selectedOptionIndex > 3) return;

    try {
      // The shared row lock orders accepted responses before the exclusive round close.
      // Scoring uses the database clock and immutable question settings.
      const accepted = await pool.query(
        `WITH active AS (
           SELECT gs.id, q.id AS question_id, q.correct_option_index, q.points, q.time_limit_seconds,
                  GREATEST(0, q.time_limit_seconds * 1000 -
                    FLOOR(EXTRACT(EPOCH FROM gs.due_at - statement_timestamp()) * 1000)::int) AS elapsed
           FROM game_sessions gs JOIN questions q ON q.quiz_id = gs.quiz_id AND q.question_order = $3
           WHERE gs.id = $1 AND gs.phase = 'question' AND gs.current_question_index = $3
             AND gs.due_at >= statement_timestamp() FOR SHARE OF gs
         )
         INSERT INTO responses (session_id, participant_id, question_id, selected_option_index,
                                is_correct, response_time_ms, points_awarded)
         SELECT id, $2, question_id, $4, correct_option_index = $4, elapsed,
                CASE WHEN correct_option_index = $4 THEN FLOOR(points * (1 - elapsed / (2000.0 * time_limit_seconds))) ELSE 0 END
         FROM active ON CONFLICT (participant_id, question_id) DO NOTHING RETURNING question_id`,
        [sessionId, playerId, questionIndex, selectedOptionIndex]
      );
      if (!accepted.rowCount) {
        const previous = await pool.query(
          `SELECT r.selected_option_index FROM responses r JOIN questions q ON q.id = r.question_id
           WHERE r.session_id = $1 AND r.participant_id = $2 AND q.question_order = $3`,
          [sessionId, playerId, questionIndex]
        );
        acknowledge?.({ pin, questionIndex, status: previous.rowCount ? 'duplicate' : 'closed',
          choice: previous.rows[0]?.selected_option_index ?? null });
        return;
      }
      acknowledge?.({ pin, questionIndex, status: 'accepted', choice: selectedOptionIndex });
      const counts = await pool.query(
        `SELECT (SELECT COUNT(*)::int FROM responses WHERE session_id = $1 AND question_id = $2) AS answers,
                (SELECT COUNT(*)::int FROM participants WHERE session_id = $1) AS players`,
        [sessionId, accepted.rows[0].question_id]
      );
      const { answers, players } = counts.rows[0];
      namespace.to(pin).emit('answer_count_updated', { answerCount: answers, questionIndex });
      if (answers >= players) await endQuestion(namespace, pin, sessionId, questionIndex);
    } catch (error) {
      console.error('[game] Could not submit answer:', error);
      socket.emit('error', 'Failed to process your answer.');
    }
  });
}
