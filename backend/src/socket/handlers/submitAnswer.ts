import { Namespace, Socket } from 'socket.io';
import { redis } from '../../config/redis';
import pool from '../../db/pool';
import {
  ServerToClientEvents,
  ClientToServerEvents,
  SocketData,
} from '../../types';
import { endQuestion } from './endQuestion';

type GameNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;

// Apply each durable response once. The marker, score and count change together,
// so a retry after a lost Redis reply cannot award the same points twice.
const projectAnswer = `
  if redis.call('HGET', KEYS[1], 'session_id') ~= ARGV[1]
    or redis.call('HGET', KEYS[1], 'question_index') ~= ARGV[2] then
    return 0
  end
  local marker = 'answered:' .. ARGV[3]
  if redis.call('HGET', KEYS[1], marker) == ARGV[2] then return 0 end
  redis.call('ZINCRBY', KEYS[2], ARGV[4], ARGV[3])
  redis.call('HSET', KEYS[1], marker, ARGV[2])
  return redis.call('HINCRBY', KEYS[1], 'answer_count', 1)
`;

export const handleSubmitAnswer = (namespace: GameNamespace, socket: GameSocket): void => {

  // Called by a player when they tap an answer option.
  socket.on('submit_answer', async (payload) => {

    try {

      const membership = socket.data.playerSession;
      if (!membership || membership.pin !== payload?.pin) {
        socket.emit('error', 'You are not registered in this game.');
        return;
      }

      const { pin, playerId, sessionId } = membership;
      const { questionIndex, selectedOptionIndex } = payload;

      // 1. Read the current session state from Redis (single HGETALL)
      const state = await redis.hgetall(`session:${pin}:state`);

      if (!state || !state.t_deadline || Number(state.session_id) !== sessionId) {
        // No active question — either game hasn't started or already ended
        return;
      }

      // 2. Guard against stale answers (player submitting for the PREVIOUS question)
      if (parseInt(state.question_index, 10) !== questionIndex) {
        return; // silently discard
      }

      const tDeadline = parseInt(state.t_deadline, 10);
      const tStart = parseInt(state.t_start, 10);

      // 3. SERVER-SIDE DEADLINE CHECK
      //    If the answer arrives after the deadline, award 0 points and reject.
      //    This is the anti-cheat: the client's visual timer doesn't matter.
      const arrivalTime = Date.now();
      if (arrivalTime > tDeadline) {
        console.log(`[game] Late submission from player ${playerId} in room ${pin}. Rejected.`);
        return;
      }

      // 4. Look up the correct answer from the DB (never trust Redis for this)
      const questionResult = await pool.query(
        `SELECT q.id, q.correct_option_index, q.time_limit_seconds, q.points
         FROM questions q
         JOIN quizzes qz ON qz.id = q.quiz_id
         JOIN game_sessions gs ON gs.quiz_id = qz.id
         WHERE gs.id = $1
         ORDER BY q.question_order ASC LIMIT 1 OFFSET $2`, [sessionId, questionIndex]
      );

      if (questionResult.rows.length === 0) return;

      const {
        id: questionId,
        correct_option_index,
        time_limit_seconds,
        points: pMax,
      } = questionResult.rows[0];

      const isCorrect = selectedOptionIndex === correct_option_index;

      // 5. SCORE DECAY FORMULA (only for correct answers within the window)
      //    Score = floor( (1 - R_time / (2 * Q_timer)) * P_max )
      //    Where:
      //      R_time   = milliseconds elapsed since the question started
      //      Q_timer  = total question duration in milliseconds
      //      P_max    = max points for this question (from DB)
      //
      //    This guarantees:
      //      - Answer immediately → P_max points (e.g. 1000)
      //      - Answer at the last ms → P_max * 0.5 (e.g. 500)
      let pointsAwarded = 0;
      if (isCorrect) {
        const rTime = arrivalTime - tStart;          // how long the player took (ms)
        const qTimer = time_limit_seconds * 1000;     // total window (ms)
        pointsAwarded = Math.floor((1 - rTime / (2 * qTimer)) * pMax);
        // Clamp to a minimum of half the max (edge case: answer right at deadline)
        pointsAwarded = Math.max(pointsAwarded, Math.floor(pMax / 2));
      }

      // The unique response is the durable scoring decision, including on retry.
      const inserted = await pool.query<{ points_awarded: number }>(
        `INSERT INTO responses
           (session_id, participant_id, question_id, selected_option_index, is_correct, response_time_ms, points_awarded)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (participant_id, question_id) DO NOTHING RETURNING points_awarded`,
        [sessionId, playerId, questionId, selectedOptionIndex, isCorrect, arrivalTime - tStart, pointsAwarded]
      );

      // On redelivery use the original decision, even if the new choice differs.
      const accepted = inserted.rows[0] ?? (await pool.query<{ points_awarded: number }>(
        `SELECT points_awarded FROM responses
         WHERE participant_id = $1 AND question_id = $2 AND session_id = $3`,
        [playerId, questionId, sessionId]
      )).rows[0];
      if (!accepted) return;

      const answerCount = Number(await redis.eval(projectAnswer, 2,
        `session:${pin}:state`, `session:${pin}:leaderboard`,
        sessionId, questionIndex, playerId, accepted.points_awarded
      ));
      if (!answerCount) return;
      namespace.to(pin).emit('answer_count_updated', { answerCount });

      // 9. EARLY TERMINATION CHECK
      //    If every connected player has answered, end the question immediately.
      const totalPlayers = await redis.scard(`room:${pin}:presence`);

      if (answerCount >= totalPlayers) {

        console.log(`[game] All ${totalPlayers} players answered in room ${pin}. Ending question early.`);

        // Remove from the scheduler's set so it doesn't fire again
        if (!await redis.zrem('game_updates', pin)) return;

        // End the question (shows leaderboard, then advances)
        await endQuestion(namespace, pin);
      }

    }
    catch (err) {
      console.error('[game] submit_answer error:', err);
      socket.emit('error', 'Failed to process your answer.');
    }

  });
};
