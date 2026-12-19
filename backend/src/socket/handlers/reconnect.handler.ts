import { logger } from '../../services/logger';
import { roomAdmission } from '../roomAdmission';
import { restoreGame } from '../../services/gameSnapshot';
import { createHash } from 'node:crypto';
import { Namespace, Socket } from 'socket.io';
import { enterRoom } from '../../services/presence';
import pool from '../../db/pool';
import { ServerToClientEvents, ClientToServerEvents, SocketData } from '../../types';

type GameNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;

export const handleReconnect = (namespace: GameNamespace, socket: GameSocket) => {

  //EVENT: rejoin_room 
  // Fired by the client after a network dropout when Socket.IO re-establishes the connection.
  socket.on('rejoin_room', roomAdmission(socket, 'player', async (payload) => {
    if (typeof payload?.resumeToken !== 'string' || !/^[a-f0-9]{64}$/.test(payload.resumeToken)) {
      socket.emit('error', 'A valid player credential is required to rejoin.');
      return;
    }
    const { playerId, pin, resumeToken } = payload;
    const tokenHash = createHash('sha256').update(resumeToken).digest('hex');
    try {
      // 1. Fetch player details, current question, and session status from PostgreSQL
      const participantResult = await pool.query(
        `SELECT p.id, p.nickname, gs.status, gs.id as session_id
         FROM participants p JOIN game_sessions gs ON gs.id = p.session_id
         WHERE p.id = $1 AND gs.pin = $2 AND p.resume_token_hash = $3 LIMIT 1`, [playerId, pin, tokenHash]
      );

      if (participantResult.rows.length === 0) {
        const removed = await pool.query(
          `SELECT 1 FROM removed_players r JOIN game_sessions gs ON gs.id = r.session_id
            WHERE gs.pin = $1 AND r.resume_token_hash = $2`, [pin, tokenHash]);
        if (removed.rowCount) socket.emit('removed_from_game', { pin });
        else socket.emit('error', 'Player record not found. Cannot reconcile session.');
        return;
      }

      const { nickname, status, session_id } = participantResult.rows[0];

      // 2. Ensure the game hasn't already ended
      if (status === 'game_finished') {
        await restoreGame(socket, session_id, pin, playerId);
        return;
      }

      await enterRoom(namespace, socket, { sessionId: session_id, pin, playerId }, nickname);
      await restoreGame(socket, session_id, pin, playerId);

      logger.info('player_reconciled', { sessionId: session_id, participantId: playerId });

    }
    catch (err) {
      logger.error('rejoin_failed', { err });
      socket.emit('error', 'An internal error occurred during reconnection.');
    }
  }));
};

