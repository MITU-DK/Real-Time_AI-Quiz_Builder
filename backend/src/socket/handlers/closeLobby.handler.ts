import { logger } from '../../services/logger';
import pool from '../../db/pool';
import { cleanupGame } from '../../services/cleanup.service';
import { GameNamespace, GameSocket } from '../../types';

// The host leaves a lobby that never started. Nothing was played, so the lobby is deleted at once instead of waiting for
// the 12-hour cleanup, and the players who joined are told so that they are not left waiting.
export function handleCloseLobby(namespace: GameNamespace, socket: GameSocket) {
  socket.on('close_lobby', async ({ pin }) => {
    const host = socket.data.host;
    if (!host || host.pin !== pin || host.expiresAt <= Date.now()) {
      socket.emit('error', 'Only the host can close this game.');
      return;
    }
    try {
      const closed = await pool.query(
        "DELETE FROM game_sessions WHERE pin = $1 AND host_id = $2 AND status = 'lobby_waiting' RETURNING id", [pin, host.userId]);
      if (!closed.rowCount) return; // already started or already gone: nothing to close
      namespace.to(pin).emit('game_closed', { pin });
      await cleanupGame(pin, []);
      logger.info('lobby_closed', { sessionId: closed.rows[0].id });
    } catch (error) {
      logger.error('close_lobby_failed', { err: error });
      socket.emit('error', 'Could not close the game.');
    }
  });
}
