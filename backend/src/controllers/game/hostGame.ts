import { logger } from '../../services/logger';
import { Request, Response } from 'express';
import { randomInt } from 'node:crypto';
import pool from '../../db/pool';

// POST /api/game/host
//
// Accepts a quizId. Generates a random 6-digit PIN and creates
// a new game_session in the database, returning the PIN so the
// host can share it with players and join the Socket.IO room.

// Helper function to generate a random 6-digit PIN (e.g. "492015")
const generatePin = (): string => randomInt(100000, 1000000).toString();

const MAX_PIN_ATTEMPTS = 8;
const UNIQUE_VIOLATION = '23505';

export const hostGame = async (req: Request, res: Response): Promise<void> => {
  const { quizId } = req.body;
  const hostId = req.user!.userId; // from authenticateToken middleware

  if (!Number.isSafeInteger(quizId) || quizId <= 0) {
    res.status(400).json({ error: 'quizId is required.' });
    return;
  }

  try {
    // PINs are unique across all sessions, so a random draw can collide with an
    // old game. Retry a bounded number of times before giving up.
    let sessionResult;
    for (let attempt = 1; ; attempt++) {
      try {
        sessionResult = await pool.query(
          `INSERT INTO game_sessions (quiz_id, host_id, pin)
           SELECT id, host_id, $3 FROM quizzes WHERE id = $1 AND host_id = $2 AND archived_at IS NULL
           FOR SHARE RETURNING id, pin`, [quizId, hostId, generatePin()]
        );
        break;
      } catch (error: any) {
        if (error?.code !== UNIQUE_VIOLATION || attempt >= MAX_PIN_ATTEMPTS) throw error;
      }
    }
    if (!sessionResult.rowCount) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }

    const newSession = sessionResult.rows[0];

    // 4. Return the PIN to the host
    res.status(201).json({
      message: 'Game session created successfully.',
      pin: newSession.pin, sessionId: newSession.id,
    });

  } catch (error: any) {
    logger.error('game_create_failed', { err: error });
    res.status(500).json({ error: 'An error occurred while creating the game session.' });
  }
};
