import { logger } from '../../services/logger';
import { Namespace, Socket } from 'socket.io';
import pool from '../../db/pool';
import {
  ServerToClientEvents,
  ClientToServerEvents,
  SocketData,
} from '../../types';

type GameNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;

export const handleStartGame = (namespace: GameNamespace, socket: GameSocket): void => {

  //EVENT: start_game
  // Only the host should emit this. We verify they own the session.
  // The backend owns the countdown — it broadcasts tDeadline and fires the question automatically.
  socket.on('start_game', async ({ pin }) => {

    try {

      // 1. Verify this socket is actually the host of the session
      const host = socket.data.host;
      if (!host || host.pin !== pin || host.expiresAt <= Date.now()) {
        socket.emit('error', 'Only the host can start the game.');
        return;
      }

      const result = await pool.query(
        `UPDATE game_sessions SET status = 'in_progress', started_at = NOW(),
                phase = 'countdown', due_at = date_trunc('milliseconds', clock_timestamp()) + interval '3 seconds'
         WHERE pin = $1 AND host_id = $2 AND status = 'lobby_waiting'
           AND EXISTS (SELECT 1 FROM participants p WHERE p.session_id = game_sessions.id)
         RETURNING due_at`, [pin, host.userId]
      );
      if (!result.rows.length) {
        const waiting = await pool.query(
          "SELECT 1 FROM game_sessions WHERE pin = $1 AND host_id = $2 AND status = 'lobby_waiting'", [pin, host.userId]);
        if (waiting.rowCount) {
          socket.emit('error', 'Wait for at least one player to join.');
          return;
        }
        socket.emit('error', 'This lobby cannot be started.');
        return;
      }
      namespace.to(pin).emit('show_countdown', { tDeadline: result.rows[0].due_at.getTime() });

    }
    catch (err) {
      logger.error('game_start_failed', { err });
      socket.emit('error', 'Failed to start the game.');
    }

  });
};
