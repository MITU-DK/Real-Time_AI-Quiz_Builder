import { Request, Response } from "express";
import pool from "../../db/pool";
import { logger } from "../../services/logger";
import { parseId, parsePage } from "../../schemas/params";

// GET /api/game/sessions?limit=20&cursor=<id>&quizId=<id>
// A game of an edited quiz is listed under the live quiz, not under the archived version it was played with.
// The host's started games, newest first, so past results can be opened without remembering a PIN.
export const listSessions = async (req: Request, res: Response): Promise<void> => {
  const hostId = req.user!.userId;
  const page = parsePage(req.query, 20);
  const quizId = req.query.quizId === undefined ? null : parseId(req.query.quizId);
  if (!page || (req.query.quizId !== undefined && quizId === null)) {
    res.status(400).json({ error: "Invalid limit, cursor or quizId." });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT gs.id, gs.pin, gs.status, gs.created_at, gs.finished_at, COALESCE(q.version_of, q.id) AS quiz_id, q.title AS quiz_title,
              (SELECT COUNT(*)::int FROM participants p WHERE p.session_id = gs.id) AS player_count
       FROM game_sessions gs JOIN quizzes q ON q.id = gs.quiz_id
       WHERE gs.host_id = $1 AND gs.status <> 'lobby_waiting'
         AND ($2::int IS NULL OR gs.id < $2) AND ($3::int IS NULL OR gs.quiz_id = $3 OR q.version_of = $3)
       ORDER BY gs.id DESC LIMIT $4`, [hostId, page.cursor, quizId, page.limit + 1]);
    const hasMore = result.rows.length > page.limit;
    const sessions = hasMore ? result.rows.slice(0, page.limit) : result.rows;
    res.status(200).json({ sessions, nextCursor: hasMore ? sessions[sessions.length - 1].id : null });
  } catch (error) {
    logger.error("sessions_list_failed", { err: error });
    res.status(500).json({ error: "Internal server error." });
  }
};
