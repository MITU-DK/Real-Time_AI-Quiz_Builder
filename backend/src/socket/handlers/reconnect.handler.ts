import { restoreGame } from '../../services/gameSnapshot';
import { createHash } from 'node:crypto';
import { Namespace, Socket } from 'socket.io';
import { redis } from '../../config/redis';
import pool from '../../db/pool';
import { ServerToClientEvents, ClientToServerEvents, SocketData } from '../../types';

type GameNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;

export const handleReconnect = (namespace: GameNamespace, socket: GameSocket) => {

  //EVENT: rejoin_room 
  // Fired by the client after a network dropout when Socket.IO re-establishes the connection.
  socket.on('rejoin_room', async (payload) => {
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
        socket.emit('error', 'Player record not found. Cannot reconcile session.');
        return;
      }

      const { nickname, status, session_id } = participantResult.rows[0];

      // 2. Ensure the game hasn't already ended
      if (status === 'game_finished') {
        await restoreGame(socket, session_id, pin, playerId);
        return;
      }

      //reconnect usually creates a new socket.
      // 3. Update the socket-to-player mapping and re-add to presence set
      const [added] = await Promise.all([
        redis.sadd(`room:${pin}:presence`, playerId.toString()), // Put them back in the room
        redis.hset(`socket:${socket.id}`, {
          playerId: playerId.toString(), pin, nickname,
        }),
        redis.expire(`socket:${socket.id}`, 86400),
      ]);

      // 4. Re-join the Socket.IO room
      socket.join(pin);

      // Update socket data
      socket.data.playerSession = { sessionId: session_id, pin, playerId };

      if (added) {
        const totalPlayers = await redis.scard(`room:${pin}:presence`);
        namespace.to(pin).emit('player_joined', { playerId, nickname, totalPlayers });
      }
      await restoreGame(socket, session_id, pin, playerId);

      console.log(`[Socket] Player "${nickname}" (id:${playerId}) successfully reconciled into room ${pin}`);

    }
    catch (err) {
      console.error('[Socket] rejoin_room error:', err);
      socket.emit('error', 'An internal error occurred during reconnection.');
    }
  });
};

