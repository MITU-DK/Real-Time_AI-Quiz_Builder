import { Request, Response } from "express";
import pool from "../../db/pool";
import { logger } from "../../services/logger";
import { parsePage } from "../../schemas/params";
import { QuizRow } from "../../types";

// GET /api/quizzes?limit=24&cursor=<id>
// Newest first. Pass the previous response's nextCursor to read the following page.
export const getMyQuizzes = async (req: Request, res: Response): Promise<void> => {

  const hostId = req.user!.userId;
  const page = parsePage(req.query);
  if (!page) {
    res.status(400).json({ error: "limit must be 1–100 and cursor a positive integer." });
    return;
  }

  try {
    const [rows, total] = await Promise.all([
      pool.query<QuizRow>(
        `SELECT * FROM quizzes WHERE host_id = $1 AND archived_at IS NULL AND ($2::int IS NULL OR id < $2)
         ORDER BY id DESC LIMIT $3`, [hostId, page.cursor, page.limit + 1]),
      pool.query<{ total: number }>(
        "SELECT COUNT(*)::int AS total FROM quizzes WHERE host_id = $1 AND archived_at IS NULL", [hostId]),
    ]);
    const hasMore = rows.rows.length > page.limit;
    const quizzes = hasMore ? rows.rows.slice(0, page.limit) : rows.rows;

    res.status(200).json({
      quizzes,
      total: total.rows[0].total,
      nextCursor: hasMore ? quizzes[quizzes.length - 1].id : null,
    });
  }
  catch (error) {
    logger.error("quiz_list_failed", { err: error });
    res.status(500).json({ error: "Internal server error." });
  }
};
