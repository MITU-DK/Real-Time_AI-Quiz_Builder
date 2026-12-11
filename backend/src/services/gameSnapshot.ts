import { presenceKey } from './presence';
import pool from '../db/pool';
import { redis } from '../config/redis';
import { GameSocket } from '../types';

// One statement gives the phase, question and accepted choice the same database snapshot.
export async function restoreGame(socket: GameSocket, sessionId: number, pin: string, playerId?: number) {
  const online = await redis.hkeys(presenceKey(pin));
  const result = await pool.query(
    `SELECT gs.status, gs.phase, gs.due_at, q.question_order, q.question_text, q.options,
            q.time_limit_seconds, q.points, q.correct_option_index,
            (SELECT selected_option_index FROM responses WHERE participant_id = $2 AND question_id = q.id) AS choice,
            (SELECT COUNT(*)::int FROM responses WHERE session_id = gs.id AND question_id = q.id) AS answers,
            (SELECT COALESCE(json_agg(board ORDER BY board.score DESC, board."playerId"::text COLLATE "C" DESC), '[]')
             FROM (SELECT p.id AS "playerId", p.nickname, COALESCE(SUM(r.points_awarded),0)::int AS score
                   FROM participants p LEFT JOIN responses r ON r.participant_id = p.id
                   WHERE p.session_id = gs.id GROUP BY p.id) board) AS standings
     FROM game_sessions gs LEFT JOIN questions q ON q.quiz_id = gs.quiz_id AND q.question_order =
       gs.current_question_index - CASE WHEN gs.phase IN ('results','final') THEN 1 ELSE 0 END
     WHERE gs.id = $1`, [sessionId, playerId ?? null]
  );
  const game = result.rows[0];
  if (!game) return;
  const onlineIds = new Set(online);
  const standings: { playerId: number; nickname: string; score: number }[] = game.standings;
  const players = standings.filter(row => onlineIds.has(String(row.playerId)))
    .map(({ playerId, nickname }) => ({ playerId, nickname }));
  const phase = game.status === 'game_finished' ? 'game_over' : game.phase ?? 'lobby';
  const question = phase === 'question' || phase === 'results' ? {
    playerCount: standings.length, questionIndex: game.question_order, questionText: game.question_text, options: game.options,
    timeLimitSeconds: game.time_limit_seconds, points: game.points, tDeadline: game.due_at.getTime(),
  } : null;
  socket.emit('reconciled', {
    phase, players, question, answerCount: game.answers, myAnswer: game.choice,
    myScore: standings.find(entry => entry.playerId === playerId)?.score ?? 0,
    correctOptionIndex: phase === 'results' ? game.correct_option_index : null,
    leaderboard: phase === 'results' || phase === 'game_over' ? standings : [],
  });
  if (phase === 'countdown') socket.emit('show_countdown', { tDeadline: game.due_at.getTime() });
}
