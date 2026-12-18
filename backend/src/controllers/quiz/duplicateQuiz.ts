import { Request, Response } from "express";
import pool from "../../db/pool";
import { logger } from "../../services/logger";
import { parseId } from "../../schemas/params";
import { QuestionRow, QuizRow } from "../../types";

// POST /api/quizzes/:id/duplicate — an independent copy in the same library.
export const duplicateQuiz = async (req: Request, res: Response): Promise<void> => {
  const quizId = parseId(req.params.id);
  if (quizId === null) { res.status(400).json({ error: "Invalid quiz ID." }); return; }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // The lock keeps a simultaneous edit from moving the questions away between the two statements.
    const source = await client.query(
      "SELECT id FROM quizzes WHERE id = $1 AND host_id = $2 AND archived_at IS NULL FOR SHARE", [quizId, req.user!.userId]);
    if (!source.rowCount) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Quiz not found." });
      return;
    }
    const { rows: [quiz] } = await client.query<QuizRow>(
      `INSERT INTO quizzes (host_id, title, topic, difficulty)
       SELECT host_id, left('Copy of ' || title, 255), topic, difficulty FROM quizzes WHERE id = $1 RETURNING *`, [quizId]);
    const questions = await client.query<QuestionRow>(
      `INSERT INTO questions (quiz_id, type, question_text, options, correct_option_index, answer, time_limit_seconds, points,
                              question_order, explanation, image_id)
       SELECT $2, type, question_text, options, correct_option_index, answer, time_limit_seconds, points, question_order, explanation, image_id
         FROM questions WHERE quiz_id = $1 ORDER BY question_order, id RETURNING *`, [quizId, quiz.id]);
    await client.query("COMMIT");
    res.status(201).json({ quiz: { ...quiz, questions: questions.rows } });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    logger.error("quiz_duplicate_failed", { err: error });
    res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
};
