import { logger } from '../../services/logger';
import { Request, Response } from 'express';
import pool from '../../db/pool';
import { isPin } from '../../schemas/params';
import { GameResultsResponse, GameResultEntry } from '../../types';
import { teamsFor } from '../../services/standings';

// GET /api/game/:pin/results
//
// Returns the final leaderboard for a finished game.
// Requires a valid JWT belonging to the session owner.
//
// Response shape: GameResultsResponse
//   { pin, status, players: [{ playerId, nickname, score, finalRank }] }

export const getGameResults = async (req: Request, res: Response): Promise<void> => {
  const { pin } = req.params;
  if (!isPin(pin)) {
    res.status(400).json({ error: 'Invalid game PIN.' });
    return;
  }

  try {

    // 1. Look up the game session by PIN
    const sessionResult = await pool.query(`SELECT id, status FROM game_sessions WHERE pin = $1 AND host_id = $2 LIMIT 1`, [pin, req.user!.userId]);

    if (sessionResult.rows.length === 0) {
      res.status(404).json({ error: 'Game session not found.' });
      return;
    }

    const session = sessionResult.rows[0];

    // 2. Only expose results for finished games.
    //    If the game is still in progress, the client should be reading
    //    real-time data from the WebSocket, not this endpoint.
    if (session.status !== 'game_finished') {
      res.status(409).json({ error: 'Game has not finished yet.' });
      return;
    }

    // 3. Fetch all participants ordered by final_rank ascending (1st place first).
    //    final_rank is written by endQuestion.ts when game_over fires.
    const participantsResult = await pool.query(
      `SELECT id, nickname, score, final_rank, team_index FROM participants WHERE session_id = $1 ORDER BY final_rank ASC NULLS LAST`, [session.id]
    );

    const players: GameResultEntry[] = participantsResult.rows.map((row) => ({
      playerId: row.id,
      nickname: row.nickname,
      score: row.score,
      finalRank: row.final_rank ?? null,
      teamIndex: row.team_index ?? null,
    }));
    const teamCount = (await pool.query('SELECT team_count FROM game_sessions WHERE id = $1', [session.id])).rows[0].team_count;

    const response: GameResultsResponse = {
      pin,
      status: session.status,
      players,
      teams: teamsFor(players, teamCount),
    };

    res.status(200).json(response);

  } catch (err) {
    logger.error('results_read_failed', { err });
    res.status(500).json({ error: 'Failed to fetch game results.' });
  }
};
