import { PoolClient } from 'pg';
import pool from '../db/pool';
import { LeaderboardEntry, TeamStanding } from '../types';
import { teamStandings } from './teams';

// Team standings for a list of players, or an empty list when the game has no teams.
export const teamsFor = (players: { teamIndex?: number | null; score: number }[], teamCount: number): TeamStanding[] =>
  teamCount > 0 ? teamStandings(players.map(p => ({ teamIndex: p.teamIndex ?? null, score: p.score })), teamCount) : [];

// Everyone's score in rank order, with the streak and bonus of the round that just closed.
export const readStandings = async (client: PoolClient, sessionId: number, questionId: number): Promise<LeaderboardEntry[]> => (await client.query<LeaderboardEntry>(
  `SELECT p.id AS "playerId", p.nickname, s.score, COALESCE(r.streak, 0) AS streak, COALESCE(r.streak_bonus, 0) AS bonus, p.team_index AS "teamIndex"
     FROM participants p JOIN participant_scores s ON s.participant_id = p.id
     LEFT JOIN responses r ON r.participant_id = p.id AND r.question_id = $2
    WHERE p.session_id = $1 ORDER BY s.score DESC, p.id::text COLLATE "C" DESC`, [sessionId, questionId])).rows;

// Writes the final score and rank of every player, in the same order as readStandings.
export const storeFinalRanks = (client: PoolClient, sessionId: number) => client.query(
  `UPDATE participants p SET score = ranks.score, final_rank = ranks.position
     FROM (SELECT participant_id, score, ROW_NUMBER() OVER (ORDER BY score DESC, participant_id::text COLLATE "C" DESC)::int AS position
             FROM participant_scores WHERE session_id = $1) ranks
    WHERE p.id = ranks.participant_id`, [sessionId]);

// The stored final standings of a finished game, ranked, with the team standings beside them.
export async function loadFinalStandings(sessionId: number): Promise<{ finalLeaderboard: LeaderboardEntry[]; teams: TeamStanding[] }> {
  const [players, session] = await Promise.all([
    pool.query<LeaderboardEntry>(
      'SELECT id AS "playerId", nickname, score, team_index AS "teamIndex" FROM participants WHERE session_id = $1 ORDER BY final_rank', [sessionId]),
    pool.query<{ team_count: number }>('SELECT team_count FROM game_sessions WHERE id = $1', [sessionId]),
  ]);
  return { finalLeaderboard: players.rows, teams: teamsFor(players.rows, session.rows[0]?.team_count ?? 0) };
}
