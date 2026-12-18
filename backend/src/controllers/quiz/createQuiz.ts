import { Request, Response } from "express";
import { logger } from '../../services/logger';
import pool from "../../db/pool";
import { validText, readQuestion, validCount, validDifficulty, StoredQuestion } from "../../schemas/quizValidation";
import { QuizRow } from "../../types";
import { IMAGE_GONE, insertQuestions, ownsImages } from "./storedQuestions";

// POST /api/quizzes — saves a quiz and its questions, written by hand or by the AI, in one transaction.
export const createQuiz = async (req: Request, res: Response): Promise<void> => {
  const { title, topic, difficulty, questions } = req.body ?? {};
  const hostId = req.user!.userId;

  const read = Array.isArray(questions) && validCount(questions.length) ? questions.map(readQuestion) : [null];
  if (!validText(title, 255) || !validText(topic, 255) || !validDifficulty(difficulty) || read.includes(null)) {
    res.status(400).json({ error: "Provide a title, topic, difficulty and 1–20 complete questions." });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (!await ownsImages(client, hostId, read as StoredQuestion[])) {
      await client.query("ROLLBACK");
      res.status(400).json({ error: IMAGE_GONE });
      return;
    }
    const { rows: [quiz] } = await client.query<QuizRow>(
      "INSERT INTO quizzes (host_id, title, topic, difficulty) VALUES ($1, $2, $3, $4) RETURNING *", [hostId, title, topic, difficulty]);
    const saved = await insertQuestions(client, quiz.id, read as StoredQuestion[]);
    await client.query("COMMIT");
    res.status(201).json({ message: "Quiz created successfully.", quiz: { ...quiz, questions: saved } });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    logger.error('quiz_create_failed', { err: error });
    res.status(500).json({ error: "Failed to create quiz. All changes have been rolled back." });
  } finally {
    client.release();
  }
};
