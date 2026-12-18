import { PoolClient } from 'pg';
import pool from '../db/pool';
import { TeamStanding } from '../types';

// Team mode. The rules are pure functions; the database functions apply them in the lobby under a per-session
// advisory lock, so two players joining at the same moment cannot both pick the same smallest team.

export type { TeamStanding };
export type TeamAssignment = { playerId: number; teamIndex: number };

export const VALID_TEAM_COUNTS = [0, 2, 3, 4];
export const teamName = (teamIndex: number) => `Team ${teamIndex + 1}`;

// The team with the fewest players; on a tie the lowest team number.
export const pickTeam = (counts: number[]): number => counts.reduce((best, count, index) => (count < counts[best] ? index : best), 0);

// Deals players out round-robin in id order, so team sizes differ by at most one.
export const balancedAssignments = (playerIds: number[], teamCount: number): Map<number, number> =>
  new Map([...playerIds].sort((a, b) => a - b).map((id, position) => [id, position % teamCount]));

// A team's score is the average of its members' scores, so a bigger team gets no advantage. Every member counts,
// connected or not, because their answers are already in the individual standings. A team with no members is left
// out. Ranked by exact average, ties by the lower team number; the average is shown to one decimal.
export const teamStandings = (members: { teamIndex: number | null; score: number }[], teamCount: number): TeamStanding[] => {
  const standings: (TeamStanding & { exact: number })[] = [];
  for (let teamIndex = 0; teamIndex < teamCount; teamIndex++) {
    const mine = members.filter(member => member.teamIndex === teamIndex);
    if (!mine.length) continue;
    const exact = mine.reduce((sum, member) => sum + member.score, 0) / mine.length;
    standings.push({ teamIndex, name: teamName(teamIndex), members: mine.length, average: Math.round(exact * 10) / 10, exact });
  }
  return standings.sort((a, b) => b.exact - a.exact || a.teamIndex - b.teamIndex)
    .map(({ exact: _exact, ...standing }) => standing);
};

// ---- database ----

const LOCK_NAMESPACE = 7001;

async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const lockSession = (client: PoolClient, sessionId: number) =>
  client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [LOCK_NAMESPACE, sessionId]);

export async function loadAssignments(sessionId: number): Promise<{ teamCount: number; assignments: TeamAssignment[] }> {
  const [session, players] = await Promise.all([
    pool.query('SELECT team_count FROM game_sessions WHERE id = $1', [sessionId]),
    pool.query('SELECT id, team_index FROM participants WHERE session_id = $1 AND team_index IS NOT NULL ORDER BY id', [sessionId]),
  ]);
  return {
    teamCount: session.rows[0]?.team_count ?? 0,
    assignments: players.rows.map(row => ({ playerId: row.id, teamIndex: row.team_index })),
  };
}

// A newly joined player goes to the smallest team. Does nothing when teams are off, the lobby has closed, or the
// player already has a team (a resumed or moved player keeps theirs).
export const assignNewPlayer = (sessionId: number, playerId: number): Promise<void> => inTransaction(async client => {
  await lockSession(client, sessionId);
  const session = await client.query("SELECT team_count FROM game_sessions WHERE id = $1 AND status = 'lobby_waiting'", [sessionId]);
  const teamCount: number = session.rows[0]?.team_count ?? 0;
  if (!teamCount) return;
  const counts = new Array<number>(teamCount).fill(0);
  const sizes = await client.query(
    'SELECT team_index, COUNT(*)::int AS n FROM participants WHERE session_id = $1 AND team_index IS NOT NULL AND id <> $2 GROUP BY team_index',
    [sessionId, playerId]);
  for (const row of sizes.rows) if (row.team_index < teamCount) counts[row.team_index] = row.n;
  await client.query('UPDATE participants SET team_index = $3 WHERE id = $2 AND session_id = $1 AND team_index IS NULL',
    [sessionId, playerId, pickTeam(counts)]);
});

// Host: turn teams on (2–4), change the number, or off (0). Lobby only. Choosing the number already in use keeps
// the current teams, so a double click does not undo the host's moves. Returns false when refused.
export const setTeamCount = (sessionId: number, hostId: number, teamCount: number): Promise<boolean> => inTransaction(async client => {
  await lockSession(client, sessionId);
  const session = await client.query(
    "SELECT team_count FROM game_sessions WHERE id = $1 AND host_id = $2 AND status = 'lobby_waiting' FOR UPDATE", [sessionId, hostId]);
  if (!session.rowCount) return false;
  if (session.rows[0].team_count === teamCount) return true;
  await client.query('UPDATE game_sessions SET team_count = $2 WHERE id = $1', [sessionId, teamCount]);
  if (teamCount === 0) {
    await client.query('UPDATE participants SET team_index = NULL WHERE session_id = $1', [sessionId]);
    return true;
  }
  const players = await client.query('SELECT id FROM participants WHERE session_id = $1', [sessionId]);
  const dealt = balancedAssignments(players.rows.map(row => row.id), teamCount);
  await client.query(
    `UPDATE participants p SET team_index = a.team FROM unnest($2::int[], $3::int[]) AS a(id, team)
      WHERE p.id = a.id AND p.session_id = $1`, [sessionId, [...dealt.keys()], [...dealt.values()]]);
  return true;
});

// Host: move one player to another team. Lobby only, to a team that exists. Returns false when refused.
export const movePlayer = (sessionId: number, hostId: number, playerId: number, teamIndex: number): Promise<boolean> => inTransaction(async client => {
  await lockSession(client, sessionId);
  const moved = await client.query(
    `UPDATE participants p SET team_index = $4
       FROM game_sessions gs
      WHERE p.id = $3 AND p.session_id = gs.id AND gs.id = $1 AND gs.host_id = $2
        AND gs.status = 'lobby_waiting' AND $4 < gs.team_count`, [sessionId, hostId, playerId, teamIndex]);
  return (moved.rowCount ?? 0) > 0;
});
