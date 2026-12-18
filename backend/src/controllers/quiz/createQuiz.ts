import { logger } from '../../services/logger';
import { Request, Response } from "express";
import pool from "../../db/pool";
import { validText, validQuestion, validCount, validDifficulty, cleanExplanation } from "../../schemas/quizValidation";
import { QuizRow, QuestionRow } from "../../types";

export const createQuiz = async (req: Request, res: Response): Promise<void> => {

  const { title, topic, difficulty, questions } = req.body ?? {};
  const hostId = req.user!.userId;

  if (!validText(title, 255) || !validText(topic, 255) || !validDifficulty(difficulty) ||
      !Array.isArray(questions) || !validCount(questions.length) || !questions.every(validQuestion)) {
    res.status(400).json({ error: "Provide a title, topic, difficulty and 1–20 valid four-option questions." });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN"); // begin transaction, which means that either all queries will succeed or all queries will be rolled back.

    const quizResult = await client.query<QuizRow>(
      `INSERT INTO quizzes (host_id, title, topic, difficulty)
       VALUES ($1, $2, $3, $4) RETURNING *`, [hostId, title, topic, difficulty]
    );
    const newQuiz = quizResult.rows[0];  // its a quizrow table dictionary------******(id,host_id,title,topic,difficulty,created_at,updated_at)

    const insertedQuestions: QuestionRow[] = [];

    for (let i = 0; i < questions.length; i++) {

      const q = questions[i];

      const questionResult = await client.query<QuestionRow>(
        `INSERT INTO questions
           (quiz_id, question_text, options, correct_option_index, time_limit_seconds, points, question_order, explanation)
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8)
         RETURNING *`,
        [newQuiz.id, q.question_text, JSON.stringify(q.options), q.correct_option_index, q.time_limit_seconds ?? 10, q.points ?? 200, i, cleanExplanation(q.explanation)]
      );

      insertedQuestions.push(questionResult.rows[0]);

    }

    await client.query("COMMIT"); // commit transaction, which means that all queries have been succeeded.

    res.status(201).json({
      message: "Quiz created successfully.",
      quiz: { ...newQuiz, questions: insertedQuestions, },
    });
  }

  catch (error) {
    await client.query("ROLLBACK"); // rollback  to undo the changes made in the transaction
    logger.error('quiz_create_failed', { err: error });
    res.status(500).json({ error: "Failed to create quiz. All changes have been rolled back.", });
  }

  finally {
    client.release();
  }
};
