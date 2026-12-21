import { logger } from '../../services/logger';
import { redis } from '../../config/redis';
import { inTransaction } from '../../db/inTransaction';
import pool from '../../db/pool';
import { hostRoom, leftKey, presenceKey } from '../../services/presence';
import { GameNamespace, GameSocket } from '../../types';
import { broadcastTeams } from './teams.handler';
import { endQuestion } from './endQuestion';
import { onlyTheGoneAreMissing } from './submitAnswer';

type Removed = { sessionId: number; phase: string | null; index: number; teamCount: number; nickname: string };

// Deletes the player with everything they did in this game (answers, chests), and remembers their credential so the same
// browser cannot join this game again. Only the host, and only before or during the game.
async function removeFromGame(pin: string, hostId: number, playerId: number): Promise<Removed | null> {
  return inTransaction(async client => {
    // The session lock keeps a round from closing halfway through the removal.
    const { rows: [session] } = await client.query(
      `SELECT id, phase, current_question_index, team_count FROM game_sessions
        WHERE pin = $1 AND host_id = $2 AND status IN ('lobby_waiting', 'in_progress') FOR UPDATE`, [pin, hostId]);
    if (!session) return null;
    // What others stole from this player stays theirs: the theft becomes points they gained, so the row survives the delete.
    await client.query(
      `UPDATE heist_chests SET gained = stolen, stolen = 0, victim_id = NULL
        WHERE victim_id = $1 AND session_id = $2`, [playerId, session.id]);
    const { rows: [player] } = await client.query(
      'DELETE FROM participants WHERE id = $1 AND session_id = $2 RETURNING nickname, resume_token_hash', [playerId, session.id]);
    if (!player) return null;
    if (player.resume_token_hash) {
      await client.query('INSERT INTO removed_players (session_id, resume_token_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [session.id, player.resume_token_hash]);
    }
    return { sessionId: session.id, phase: session.phase, index: session.current_question_index, teamCount: session.team_count, nickname: player.nickname };
  });
}

// The question ends now if everyone still in the game has answered: the removed player was the one being waited for.
async function closeIfNobodyIsMissing(namespace: GameNamespace, pin: string, sessionId: number, index: number) {
  const { rows: [round] } = await pool.query(
    `SELECT q.id AS question_id,
            (SELECT COUNT(*)::int FROM responses r WHERE r.session_id = $1 AND r.question_id = q.id) AS answers,
            (SELECT COUNT(*)::int FROM participants p WHERE p.session_id = $1) AS players
       FROM game_sessions gs JOIN questions q ON q.quiz_id = gs.quiz_id AND q.question_order = $2
      WHERE gs.id = $1 AND gs.phase = 'question' AND gs.current_question_index = $2`, [sessionId, index]);
  if (round && (round.answers >= round.players || await onlyTheGoneAreMissing(pin, sessionId, round.question_id))) {
    await endQuestion(namespace, pin, sessionId, index);
  }
}

export function handleRemovePlayer(namespace: GameNamespace, socket: GameSocket) {
  socket.on('remove_player', async ({ pin, playerId }) => {
    const host = socket.data.host;
    if (!host || host.pin !== pin || host.expiresAt <= Date.now()) {
      socket.emit('error', 'Only the host can remove players.');
      return;
    }
    try {
      const removed = await removeFromGame(pin, host.userId, playerId);
      if (!removed) {
        socket.emit('error', 'That player cannot be removed now.');
        return;
      }
      const socketId = await redis.hget(presenceKey(pin), String(playerId));
      await redis.hdel(presenceKey(pin), String(playerId));
      await redis.hdel(leftKey(pin), String(playerId));
      if (socketId) {
        // Through the adapter, so it reaches the player on whichever server they are connected to.
        namespace.to(socketId).emit('removed_from_game', { pin });
        namespace.to(socketId).disconnectSockets(true);
      }
      namespace.to(hostRoom(pin)).emit('player_left', { playerId, nickname: removed.nickname, totalPlayers: await redis.hlen(presenceKey(pin)) });
      if (removed.teamCount > 0) await broadcastTeams(namespace, pin, removed.sessionId);
      if (removed.phase === 'question') await closeIfNobodyIsMissing(namespace, pin, removed.sessionId, removed.index);
      logger.info('player_removed', { sessionId: removed.sessionId, participantId: playerId });
    } catch (error) {
      logger.error('remove_player_failed', { err: error });
      socket.emit('error', 'Could not remove the player.');
    }
  });
}
