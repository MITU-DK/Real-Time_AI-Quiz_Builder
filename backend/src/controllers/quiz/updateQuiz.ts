import { Request, Response } from "express";
import pool from "../../db/pool";
import { logger } from "../../services/logger";
import { parseId } from "../../schemas/params";
import { validText, validQuestion, cleanExplanation } from "../../schemas/quizValidation";

// PUT /api/quizzes/:id
// Corrects a quiz's title and the text, options and answer key of its existing questions. Questions keep
// their IDs, so past games stay attached to the quiz. Their stored scores are not recalculated.
// Adding, removing or reordering questions is not supported. A quiz cannot be edited mid-game.
export const updateQuiz = async (req: Request, res: Response): Promise<void> => {
  const quizId = parseId(req.params.id);
  const hostId = req.user!.userId;
  const { title, questions } = req.body ?? {};

  if (quizId === null) {
    res.status(400).json({ error: "Invalid quiz ID." });
    return;
  }
  if (!validText(title, 255) || !Array.isArray(questions) || questions.length > 20 ||
      !questions.every(q => q && Number.isSafeInteger(q.id) && validQuestion(q))) {
    res.status(400).json({ error: "Provide a title and every question with its id, text, four options and answer." });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const quiz = await client.query(
      "SELECT id FROM quizzes WHERE id = $1 AND host_id = $2 AND archived_at IS NULL FOR UPDATE", [quizId, hostId]);
    if (!quiz.rowCount) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Quiz not found." });
      return;
    }

    const running = await client.query("SELECT 1 FROM game_sessions WHERE quiz_id = $1 AND status = 'in_progress' LIMIT 1", [quizId]);
    if (running.rowCount) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "A game of this quiz is in progress. Edit it after the game ends." });
      return;
    }

    const homework = await client.query("SELECT 1 FROM assignments WHERE quiz_id = $1 AND deadline > clock_timestamp() LIMIT 1", [quizId]);
    if (homework.rowCount) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "This quiz is assigned as homework that is still open. Edit it after the deadline." });
      return;
    }

    const existing = await client.query<{ id: number }>("SELECT id FROM questions WHERE quiz_id = $1", [quizId]);
    const known = new Set(existing.rows.map(row => row.id));
    const submitted = new Set<number>(questions.map(q => q.id));
    if (submitted.size !== questions.length || submitted.size !== known.size || [...submitted].some(id => !known.has(id))) {
      await client.query("ROLLBACK");
      res.status(400).json({ error: "Submit every existing question exactly once. Adding or removing questions is not supported." });
      return;
    }

    for (const q of questions) {
      await client.query(
        // An edit that does not mention the explanation leaves it as it is; sending null or "" clears it.
        `UPDATE questions SET question_text = $1, options = $2::jsonb, correct_option_index = $3,
           explanation = CASE WHEN $6::boolean THEN $7 ELSE explanation END
         WHERE id = $4 AND quiz_id = $5`,
        [q.question_text, JSON.stringify(q.options), q.correct_option_index, q.id, quizId,
         q.explanation !== undefined, cleanExplanation(q.explanation)]);
    }
    await client.query("UPDATE quizzes SET title = $1, updated_at = NOW() WHERE id = $2", [title, quizId]);
    await client.query("COMMIT");

    const saved = await pool.query("SELECT * FROM quizzes WHERE id = $1", [quizId]);
    const savedQuestions = await pool.query("SELECT * FROM questions WHERE quiz_id = $1 ORDER BY question_order ASC", [quizId]);
    res.status(200).json({ ...saved.rows[0], questions: savedQuestions.rows });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    logger.error("quiz_update_failed", { err: error });
    res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
};
