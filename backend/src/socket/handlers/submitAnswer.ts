import { logger } from '../../services/logger';
import pool from '../../db/pool';
import { GameNamespace, GameSocket } from '../../types';
import { storable } from '../../schemas/text';
import { endQuestion } from './endQuestion';
import { hostRoom, playersGone } from '../../services/presence';
import { storeAnswer } from '../../services/answerStore';
import { shareRun } from '../../services/shareRun';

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

// Tells the host how many have answered, and ends the question once nobody is left to wait for.
async function checkRound(namespace: GameNamespace, pin: string, sessionId: number, questionId: number, questionIndex: number) {
  const counts = await pool.query(
    `SELECT (SELECT COUNT(*)::int FROM responses WHERE session_id = $1 AND question_id = $2) AS answers,
            (SELECT COUNT(*)::int FROM participants WHERE session_id = $1) AS players`, [sessionId, questionId]);
  const { answers, players } = counts.rows[0];
  // Only the host screen renders the tally, so it is not fanned out to every player.
  namespace.to(hostRoom(pin)).emit('answer_count_updated', { answerCount: answers, questionIndex });
  if (answers >= players || await onlyTheGoneAreMissing(pin, sessionId, questionId)) {
    await endQuestion(namespace, pin, sessionId, questionIndex);
  }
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
    let questionId: number;

    try {
      const stored = await storeAnswer(sessionId, questionIndex, playerId, given, selectedOptionIndex);
      if (stored === null) {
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
      questionId = stored;
    } catch (error) {
      logger.error('answer_failed', { sessionId, participantId: playerId, questionIndex, err: error });
      socket.emit('error', 'Failed to process your answer.');
      return;
    }

    // The answer is stored, so a problem from here on is not the player's: the scheduler still ends the question on time.
    // A whole class can answer in the same instant, and checking the round once for each of them used up every database
    // connection until later answers were refused.
    try {
      await shareRun(`${sessionId}:${questionId}`, () => checkRound(namespace, pin, sessionId, questionId, questionIndex));
    } catch (error) {
      logger.error('round_check_failed', { sessionId, questionIndex, err: error });
    }
  });
}
