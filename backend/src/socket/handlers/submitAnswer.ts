import { logger } from '../../services/logger';
import pool from '../../db/pool';
import { GameNamespace, GameSocket } from '../../types';
import { storable } from '../../schemas/text';
import { endQuestion } from './endQuestion';
import { hostRoom, playersGone } from '../../services/presence';

// True when everyone who has not answered left the game a while ago. Without this, one closed tab would make the whole
// class sit through every question's full time.
export async function onlyTheGoneAreMissing(pin: string, sessionId: number, questionId: number): Promise<boolean> {
  const gone = await playersGone(pin);
  if (!gone.length) return false;
  const waiting = await pool.query(
    `SELECT 1 FROM participants p WHERE p.session_id = $1 AND p.id <> ALL($3::int[])
        AND NOT EXISTS (SELECT 1 FROM responses r WHERE r.participant_id = p.id AND r.question_id = $2) LIMIT 1`, [sessionId, questionId, gone]);
  return !waiting.rowCount;
}

export function handleSubmitAnswer(namespace: GameNamespace, socket: GameSocket) {
  socket.on('submit_answer', async (payload, acknowledge) => {
    const membership = socket.data.playerSession;
    if (!membership || membership.pin !== payload?.pin) {
      socket.emit('error', 'You are not registered in this game.');
      return;
    }
    const { sessionId, playerId, pin } = membership;
    const { questionIndex, selectedOptionIndex = null } = payload;
    const answer = typeof payload.answer === 'string' ? storable(payload.answer) : payload.answer ?? null;
    const given = JSON.stringify(answer ?? selectedOptionIndex);

    try {
      // The shared row lock orders accepted responses before the exclusive round close.
      // Scoring uses the database clock and immutable question settings.
      // An answer that does not fit the question grades as NULL and is not stored, so it costs the player nothing.
      // A run of consecutive correct answers adds +50 per answer after the first, capped at +150. The bonus is
      // folded into points_awarded (so every score sum stays right) and kept in streak/streak_bonus for reproducibility.
      const accepted = await pool.query(
        `WITH active AS (
           SELECT gs.id, q.id AS question_id, q.quiz_id, q.points,
                  grade_answer(q.type, q.correct_option_index, q.answer, q.options, $4::jsonb) AS correct, q.time_limit_seconds,
                  GREATEST(0, q.time_limit_seconds * 1000 -
                    FLOOR(EXTRACT(EPOCH FROM gs.due_at - statement_timestamp()) * 1000)::int) AS elapsed
           FROM game_sessions gs JOIN questions q ON q.quiz_id = gs.quiz_id AND q.question_order = $3
           WHERE gs.id = $1 AND gs.phase = 'question' AND gs.current_question_index = $3
             AND gs.due_at >= statement_timestamp() FOR SHARE OF gs
         ), scored AS (
           SELECT a.*,
                  COALESCE((SELECT r.streak FROM responses r JOIN questions pq ON pq.id = r.question_id
                             WHERE r.participant_id = $2 AND pq.quiz_id = a.quiz_id AND pq.question_order = $3 - 1
                               AND r.is_correct), 0) AS previous_streak
           FROM active a
         )
         INSERT INTO responses (session_id, participant_id, question_id, selected_option_index, given,
                                is_correct, response_time_ms, points_awarded, streak, streak_bonus)
         SELECT id, $2, question_id, $5::int, CASE WHEN $5::int IS NULL THEN $4::jsonb END, correct, elapsed,
                CASE WHEN correct THEN FLOOR(points * (1 - elapsed / (2000.0 * time_limit_seconds))) + LEAST(150, 50 * previous_streak) ELSE 0 END,
                CASE WHEN correct THEN previous_streak + 1 ELSE 0 END,
                CASE WHEN correct THEN LEAST(150, 50 * previous_streak) ELSE 0 END
         FROM scored WHERE correct IS NOT NULL ON CONFLICT (participant_id, question_id) DO NOTHING RETURNING question_id`,
        [sessionId, playerId, questionIndex, given, selectedOptionIndex]
      );
      if (!accepted.rowCount) {
        const previous = await pool.query(
          `SELECT COALESCE(r.given, to_jsonb(r.selected_option_index)) AS choice FROM responses r JOIN questions q ON q.id = r.question_id
           WHERE r.session_id = $1 AND r.participant_id = $2 AND q.question_order = $3`,
          [sessionId, playerId, questionIndex]
        );
        acknowledge?.({ pin, questionIndex, status: previous.rowCount ? 'duplicate' : 'closed',
          choice: previous.rows[0]?.choice ?? null });
        return;
      }
      acknowledge?.({ pin, questionIndex, status: 'accepted', choice: answer ?? selectedOptionIndex });
      const counts = await pool.query(
        `SELECT (SELECT COUNT(*)::int FROM responses WHERE session_id = $1 AND question_id = $2) AS answers,
                (SELECT COUNT(*)::int FROM participants WHERE session_id = $1) AS players`,
        [sessionId, accepted.rows[0].question_id]
      );
      const { answers, players } = counts.rows[0];
      // Only the host screen renders the tally, so it is not fanned out to every player.
      namespace.to(hostRoom(pin)).emit('answer_count_updated', { answerCount: answers, questionIndex });
      if (answers >= players || await onlyTheGoneAreMissing(pin, sessionId, accepted.rows[0].question_id)) {
        await endQuestion(namespace, pin, sessionId, questionIndex);
      }
    } catch (error) {
      logger.error('answer_failed', { sessionId, participantId: playerId, questionIndex, err: error });
      socket.emit('error', 'Failed to process your answer.');
    }
  });
}
