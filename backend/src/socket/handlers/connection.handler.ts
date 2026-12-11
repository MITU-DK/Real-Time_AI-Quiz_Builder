import { roomAdmission } from '../roomAdmission';
import { restoreGame } from '../../services/gameSnapshot';
import { randomBytes, createHash } from 'node:crypto';
import { Namespace, Socket } from 'socket.io';
import { enterRoom } from '../../services/presence';
import { verifyHostToken } from '../../controllers/auth/utils';
import pool from '../../db/pool';
import { ServerToClientEvents, ClientToServerEvents, SocketData, JoinRoomPayload, } from '../../types';

type GameNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;

export const handleConnection = (namespace: GameNamespace, socket: GameSocket) => {

  // EVENT: join_room 
  // Fired when a player enters a PIN and nickname on the join screen
  socket.on('join_room', roomAdmission(socket, 'player', async (payload: JoinRoomPayload) => {

    const { pin, nickname } = payload;

    try {
      // 1. Validate the session PIN against the database
      const sessionResult = await pool.query(
        `SELECT id, host_id, status FROM game_sessions WHERE pin = $1 LIMIT 1`, [pin]);

      if (sessionResult.rows.length === 0) {
        socket.emit('error', 'Invalid game PIN. Please check and try again.');
        return;
      }

      const session = sessionResult.rows[0];

      if (session.status !== 'lobby_waiting') {
        socket.emit('error', 'This game has already started or has ended.');
        return;
      }

      // 2. Insert participant into the database to get a persistent playerId
      const resumeToken = payload.resumeToken ?? randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(resumeToken).digest('hex');
      const participantResult = await pool.query(
        `INSERT INTO participants (session_id, nickname, score, resume_token_hash)
         SELECT id, $2, 0, $3 FROM game_sessions WHERE id = $1 AND status = 'lobby_waiting'
         FOR SHARE ON CONFLICT (session_id, nickname) DO UPDATE SET nickname = EXCLUDED.nickname
         WHERE participants.resume_token_hash = EXCLUDED.resume_token_hash RETURNING id`, [session.id, nickname, tokenHash]
      );

      if (participantResult.rows.length === 0) { //participant already exist.
        socket.emit('error', 'The lobby has closed or that nickname is already taken.');
        return;
      }

      const playerId = participantResult.rows[0].id;

      await enterRoom(namespace, socket, { sessionId: session.id, pin, playerId }, nickname);
      socket.emit('player_registered', { playerId, nickname, pin, resumeToken });

      console.log(`[Socket] Player "${nickname}" (id:${playerId}) joined room ${pin}`);

    }

    catch (err) {
      console.error('[Socket] join_room error:', err);
      socket.emit('error', 'An internal error occurred while joining the room.');
    }

  }));

  // EVENT: join_as_host
  // Fired by the quiz host's browser after they create a game session via the REST API.
  // The host joins the Socket.IO room so they can:
  //   - See player_joined events as players enter the lobby
  //   - Emit start_game when ready
  //   - Receive question_start / question_end / game_over alongside everyone else
  socket.on('join_as_host', roomAdmission(socket, 'host', async (payload) => {
    let claims: ReturnType<typeof verifyHostToken>;
    try {
      claims = verifyHostToken(payload?.token);
    } catch {
      socket.emit('error', 'A valid host login is required.');
      return;
    }
    const { pin } = payload;
    const hostId = claims.userId;

    try {

      // 1. Verify this hostId actually owns the session with this PIN
      const sessionResult = await pool.query(
        `SELECT id, host_id, status FROM game_sessions WHERE pin = $1 LIMIT 1`, [pin]
      );

      if (sessionResult.rows.length === 0) {
        socket.emit('error', 'Invalid game PIN.');
        return;
      }

      const session = sessionResult.rows[0];

      if (session.host_id !== hostId) {
        socket.emit('error', 'You are not the host of this session.');
        return;
      }

      // 2. Store host identity on the socket
      //    startGame.ts checks the host grant before allowing start_game
      socket.data.host = { userId: hostId, pin, expiresAt: claims.exp * 1000 };

      // 3. Join the Socket.IO room (same room key as players, different role)
      socket.join(pin);

      await restoreGame(socket, session.id, pin);

    } catch (err) {
      console.error('[Socket] join_as_host error:', err);
      socket.emit('error', 'An internal error occurred while joining as host.');
    }

  }));

};

