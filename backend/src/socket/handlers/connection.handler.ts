import { logger } from '../../services/logger';
import { roomAdmission } from '../roomAdmission';
import { restoreGame } from '../../services/gameSnapshot';
import { randomBytes, createHash } from 'node:crypto';
import { Namespace, Socket } from 'socket.io';
import { cleanName } from '../../schemas/text';
import { enterRoom, hostRoom } from '../../services/presence';
import { assignNewPlayer, loadAssignments } from '../../services/teams';
import { shareRun } from '../../services/shareRun';
import { verifyHostToken } from '../../controllers/auth/utils';
import pool from '../../db/pool';
import { ServerToClientEvents, ClientToServerEvents, SocketData, JoinRoomPayload, } from '../../types';

type GameNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;

export const handleConnection = (namespace: GameNamespace, socket: GameSocket) => {

  // EVENT: join_room 
  // Fired when a player enters a PIN and nickname on the join screen
  socket.on('join_room', roomAdmission(socket, 'player', async (payload: JoinRoomPayload) => {

    const { pin } = payload;
    const nickname = cleanName(payload.nickname, 50);
    if (!nickname) {
      socket.emit('error', 'Enter a nickname that people can read.');
      return;
    }

    try {
      // 1. Validate the session PIN against the database
      const sessionResult = await pool.query(
        `SELECT id, host_id, status FROM game_sessions WHERE pin = $1 LIMIT 1`, [pin]);

      if (sessionResult.rows.length === 0) {
        socket.emit('error', 'Invalid game PIN. Please check and try again.');
        return;
      }

      const session = sessionResult.rows[0];

      const resumeToken = payload.resumeToken ?? randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(resumeToken).digest('hex');

      // Someone who is already in this game went back to the join page. They keep their place.
      const own = payload.resumeToken ? (await pool.query(
        'SELECT id, nickname FROM participants WHERE session_id = $1 AND resume_token_hash = $2', [session.id, tokenHash])).rows[0] : undefined;

      if (payload.resumeToken && (await pool.query(
        'SELECT 1 FROM removed_players WHERE session_id = $1 AND resume_token_hash = $2', [session.id, tokenHash])).rowCount) {
        socket.emit('error', 'The host removed you from this game.');
        return;
      }

      if (session.status !== 'lobby_waiting') {
        if (own) {
          // The game page takes it from here: it resumes with this credential.
          socket.emit('player_registered', { playerId: own.id, nickname: own.nickname, pin, resumeToken });
          return;
        }
        socket.emit('error', 'This game has already started or has ended.');
        return;
      }

      // 2. Insert participant into the database to get a persistent playerId. A player who came back with another name
      //    is renamed instead, so a corrected name leaves no second, empty player behind.
      const renamed = !!own && own.nickname !== nickname;
      const participantResult = renamed ? await pool.query(
        `UPDATE participants SET nickname = $2 WHERE id = $1 AND NOT EXISTS
           (SELECT 1 FROM participants x WHERE x.session_id = $3 AND x.nickname = $2) RETURNING id, false AS inserted`,
        [own.id, nickname, session.id]
      ) : await pool.query(
        `INSERT INTO participants (session_id, nickname, score, resume_token_hash)
         SELECT id, $2, 0, $3 FROM game_sessions WHERE id = $1 AND status = 'lobby_waiting'
         FOR SHARE ON CONFLICT (session_id, nickname) DO UPDATE SET nickname = EXCLUDED.nickname
         WHERE participants.resume_token_hash = EXCLUDED.resume_token_hash RETURNING id, (xmax = 0) AS inserted`, [session.id, nickname, tokenHash]
      );

      if (participantResult.rows.length === 0) { //participant already exist.
        socket.emit('error', 'The lobby has closed or that nickname is already taken.');
        return;
      }

      const playerId = participantResult.rows[0].id;

      try {
        await enterRoom(namespace, socket, { sessionId: session.id, pin, playerId }, nickname, renamed);
      } catch (error) {
        // Do not leave a nickname reserved by a join that never completed. A resumed
        // participant keeps their row; only a row created by this attempt is released.
        if (participantResult.rows[0].inserted) {
          await pool.query(
            `DELETE FROM participants WHERE id = $1 AND session_id = $2 AND NOT EXISTS
               (SELECT 1 FROM responses WHERE participant_id = $1)`, [playerId, session.id]
          ).catch(cleanupError => logger.error('failed_join_release_failed', { err: cleanupError }));
        }
        throw error;
      }
      socket.emit('player_registered', { playerId, nickname, pin, resumeToken });

      // With teams on, a new player takes the smallest team. That moves nobody else, so only they and the host hear it.
      // The team count is read after the insert: if the host turns teams on later, their deal includes this player.
      const teams = await pool.query('SELECT team_count FROM game_sessions WHERE id = $1', [session.id]);
      if (teams.rows[0]?.team_count > 0) {
        if (participantResult.rows[0].inserted) await assignNewPlayer(session.id, playerId);
        const mine = await pool.query('SELECT team_index FROM participants WHERE id = $1 AND team_index IS NOT NULL', [playerId]);
        socket.emit('teams_updated', { teamCount: teams.rows[0].team_count,
          assignments: mine.rows.map(row => ({ playerId, teamIndex: row.team_index })) });
        await shareRun(`teams:${session.id}`, async () => {
          namespace.to(hostRoom(pin)).emit('teams_updated', await loadAssignments(session.id));
        });
      }

      logger.info('player_joined', { sessionId: session.id, participantId: playerId });

    }

    catch (err) {
      logger.error('join_room_failed', { err });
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
      await socket.join([pin, hostRoom(pin)]);

      await restoreGame(socket, session.id, pin);

    } catch (err) {
      logger.error('join_as_host_failed', { err });
      socket.emit('error', 'An internal error occurred while joining as host.');
    }

  }));

};

