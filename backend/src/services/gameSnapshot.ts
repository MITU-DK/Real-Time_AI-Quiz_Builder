import { presenceKey } from './presence';
import pool from '../db/pool';
import { redis } from '../config/redis';
import { GameSocket } from '../types';
import { heistSnapshot } from './heist';
import { teamsFor } from './standings';
import { placeOf } from './audience';

// What a screen needs when it connects. One statement gives the phase, question and accepted choice the same database
// snapshot. Without a playerId this is a host screen, which lists every player. A player gets only their own part: every
// phone asks for this when it opens the game page, so it must not cost a list of the whole class each time.
export async function restoreGame(socket: GameSocket, sessionId: number, pin: string, playerId?: number) {
  const isHost = playerId === undefined;
  const online = isHost ? await redis.hkeys(presenceKey(pin)) : [];
  const result = await pool.query(
    `SELECT gs.status, gs.phase, gs.due_at, gs.team_count, gs.mode, q.question_order, q.type, q.image_id, q.answer, q.question_text, q.options,
            q.time_limit_seconds, q.points, q.correct_option_index, q.explanation,
            mine.choice, mine.is_correct, me.team_index AS my_team,
            (SELECT score FROM participant_scores WHERE participant_id = me.id) AS my_score,
            (SELECT COUNT(*)::int FROM participants WHERE session_id = gs.id) AS player_count,
            (SELECT COUNT(*)::int FROM responses WHERE session_id = gs.id AND question_id = q.id) AS answers,
            CASE WHEN $3 OR gs.phase IN ('heist','results') OR gs.status = 'game_finished' THEN
              (SELECT COALESCE(json_agg(board ORDER BY board.score DESC, board."playerId"::text COLLATE "C" DESC), '[]')
               FROM (SELECT p.id AS "playerId", p.nickname, s.score, p.team_index AS "teamIndex"
                     FROM participants p JOIN participant_scores s ON s.participant_id = p.id
                     WHERE p.session_id = gs.id) board) END AS standings
     FROM game_sessions gs LEFT JOIN questions q ON q.quiz_id = gs.quiz_id AND q.question_order =
       gs.current_question_index - CASE WHEN gs.phase IN ('heist','results','final') THEN 1 ELSE 0 END
     LEFT JOIN participants me ON me.id = $2 AND me.session_id = gs.id
     LEFT JOIN LATERAL (SELECT COALESCE(given, to_jsonb(selected_option_index)) AS choice, is_correct
                          FROM responses WHERE participant_id = $2 AND question_id = q.id) mine ON true
     WHERE gs.id = $1`, [sessionId, playerId ?? null, isHost]
  );
  const game = result.rows[0];
  if (!game) return;
  const onlineIds = new Set(online);
  const standings: { playerId: number; nickname: string; score: number; teamIndex: number | null }[] = game.standings ?? [];
  const players = standings.filter(row => onlineIds.has(String(row.playerId)))
    .map(({ playerId, nickname }) => ({ playerId, nickname }));
  const phase = game.status === 'game_finished' ? 'game_over' : game.phase ?? 'lobby';
  const closed = phase === 'heist' || phase === 'results'; // the round is over, so its answer may be shown
  const ranked = closed || phase === 'game_over';
  const place = !isHost && ranked ? placeOf(standings, playerId) : null;
  const assignments = isHost
    ? standings.filter(row => row.teamIndex !== null).map(row => ({ playerId: row.playerId, teamIndex: row.teamIndex! }))
    : game.my_team === null ? [] : [{ playerId, teamIndex: game.my_team }];
  const question = phase === 'question' || closed ? {
    playerCount: game.player_count, questionIndex: game.question_order, questionText: game.question_text, type: game.type, imageId: game.image_id, options: game.options,
    timeLimitSeconds: game.time_limit_seconds, points: game.points, tDeadline: game.due_at.getTime(),
  } : null;
  socket.emit('reconciled', {
    phase, players, question, answerCount: game.answers, myAnswer: game.choice,
    myScore: game.my_score ?? 0,
    correctOptionIndex: closed ? game.correct_option_index : null,
    correctAnswer: closed ? game.answer : null,
    myCorrect: closed ? game.is_correct ?? false : null,
    // Like the answer key, the explanation is only sent once the round has closed.
    explanation: closed ? game.explanation : null,
    leaderboard: place ? place.rows : ranked ? standings : [],
    ...(place && { you: place.you }),
    mode: game.mode,
    heist: phase === 'heist' ? { tDeadline: game.due_at.getTime(), ...await heistSnapshot(sessionId, game.question_order, playerId) } : null,
    teamCount: game.team_count,
    assignments,
    teams: ranked ? teamsFor(standings, game.team_count) : [],
  });
  if (phase === 'countdown') socket.emit('show_countdown', { tDeadline: game.due_at.getTime() });
}
