import { logger } from '../../services/logger';
import { Request, Response } from "express";
import pool from "../../db/pool";
import { parseId } from "../../schemas/params";

export const deleteQuiz = async (req: Request, res: Response): Promise<void> => {

  const quizId = parseId(req.params.id);
  const hostId = req.user!.userId;            //get hostid from jwt token

  if (quizId === null) {
    res.status(400).json({ error: "Invalid quiz ID." });
    return;
  }

  try {
    const result = await pool.query(
      "UPDATE quizzes SET archived_at = NOW() WHERE archived_at IS NULL AND id = $1 AND host_id = $2 RETURNING id", [quizId, hostId]);

    if (result.rowCount === 0) {
      res.status(404).json({ error: "Quiz not found." });
      return;
    }

    res.status(200).json({ message: "Quiz archived successfully." });
  }

  catch (error) {
    logger.error('quiz_archive_failed', { err: error });
    res.status(500).json({ error: "Internal server error." });
  }
};
