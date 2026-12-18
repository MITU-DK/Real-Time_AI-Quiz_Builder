import pool from '../db/pool';
import { LeaderboardEntry, TeamStanding } from '../types';
import { teamStandings } from './teams';

// Team standings for a list of players, or an empty list when the game has no teams.
export const teamsFor = (players: { teamIndex?: number | null; score: number }[], teamCount: number): TeamStanding[] =>
  teamCount > 0 ? teamStandings(players.map(p => ({ teamIndex: p.teamIndex ?? null, score: p.score })), teamCount) : [];

// The stored final standings of a finished game, ranked, with the team standings beside them.
export async function loadFinalStandings(sessionId: number): Promise<{ finalLeaderboard: LeaderboardEntry[]; teams: TeamStanding[] }> {
  const [players, session] = await Promise.all([
    pool.query<LeaderboardEntry>(
      'SELECT id AS "playerId", nickname, score, team_index AS "teamIndex" FROM participants WHERE session_id = $1 ORDER BY final_rank', [sessionId]),
    pool.query<{ team_count: number }>('SELECT team_count FROM game_sessions WHERE id = $1', [sessionId]),
  ]);
  return { finalLeaderboard: players.rows, teams: teamsFor(players.rows, session.rows[0]?.team_count ?? 0) };
}
