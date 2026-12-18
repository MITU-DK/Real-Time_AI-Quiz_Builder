import { logger } from '../../services/logger';
import pool from '../../db/pool';
import { loadAssignments, movePlayer, setTeamCount } from '../../services/teams';
import { GameNamespace, GameSocket } from '../../types';

// Tells everyone in the room how the lobby is split. Players pick out their own entry by playerId.
export async function broadcastTeams(namespace: GameNamespace, pin: string, sessionId: number) {
  namespace.to(pin).emit('teams_updated', await loadAssignments(sessionId));
}

// Host-only lobby controls: set_teams (off, or 2–4 teams, dealt out evenly) and move_player.
export function handleTeams(namespace: GameNamespace, socket: GameSocket) {
  // The socket must be this game's host with an unexpired login; returns the session id or null.
  const hostedSession = async (pin: string): Promise<number | null> => {
    const host = socket.data.host;
    if (!host || host.pin !== pin || host.expiresAt <= Date.now()) {
      socket.emit('error', 'Only the host can change teams.');
      return null;
    }
    const { rows } = await pool.query('SELECT id FROM game_sessions WHERE pin = $1 AND host_id = $2', [pin, host.userId]);
    if (!rows.length) { socket.emit('error', 'Only the host can change teams.'); return null; }
    return rows[0].id;
  };

  socket.on('set_teams', async ({ pin, teamCount }) => {
    try {
      const sessionId = await hostedSession(pin);
      if (sessionId === null) return;
      if (!await setTeamCount(sessionId, socket.data.host!.userId, teamCount)) {
        socket.emit('error', 'Teams can only be changed in the lobby.');
        return;
      }
      await broadcastTeams(namespace, pin, sessionId);
    } catch (error) {
      logger.error('set_teams_failed', { err: error });
      socket.emit('error', 'Could not change the teams.');
    }
  });

  socket.on('move_player', async ({ pin, playerId, teamIndex }) => {
    try {
      const sessionId = await hostedSession(pin);
      if (sessionId === null) return;
      if (!await movePlayer(sessionId, socket.data.host!.userId, playerId, teamIndex)) {
        socket.emit('error', 'That player cannot be moved to that team.');
        return;
      }
      await broadcastTeams(namespace, pin, sessionId);
    } catch (error) {
      logger.error('move_player_failed', { err: error });
      socket.emit('error', 'Could not move the player.');
    }
  });
}
