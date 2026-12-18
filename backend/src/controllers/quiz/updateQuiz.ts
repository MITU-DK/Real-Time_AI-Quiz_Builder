import { Request, Response } from "express";
import type { PoolClient } from "pg";
import pool from "../../db/pool";
import { logger } from "../../services/logger";
import { parseId } from "../../schemas/params";
import { validText, validCount, validDifficulty, readQuestion, StoredQuestion } from "../../schemas/quizValidation";
import { QuestionRow } from "../../types";
import { IMAGE_GONE, insertQuestions, ownsImages } from "./storedQuestions";

// An edit that does not mention one of these keeps what the question had; sending null or "" clears an explanation or image.
const KEPT_WHEN_ABSENT = ["type", "explanation", "time_limit_seconds", "points", "image_id"] as const;

const inRightOrder = (q: StoredQuestion | QuestionRow) => (q.answer as number[]).map(place => q.options[place]);

// The submitted question in stored form. An "order" question whose right sequence did not change keeps its stored mix, so
// sending it back untouched is not seen as a change.
function merge(raw: Record<string, unknown>, existing: QuestionRow | undefined): StoredQuestion | null {
  if (!existing) return readQuestion(raw);
  const merged = { ...raw };
  for (const field of KEPT_WHEN_ABSENT) if (merged[field] === undefined) merged[field] = existing[field];
  const read = readQuestion(merged);
  if (read?.type === "order" && existing.type === "order" &&
      JSON.stringify(inRightOrder(read)) === JSON.stringify(inRightOrder(existing))) {
    return { ...read, options: existing.options, answer: existing.answer };
  }
  return read;
}

const fingerprint = (q: StoredQuestion | QuestionRow) => JSON.stringify([
  q.type, q.question_text, q.options, q.correct_option_index, q.answer, q.time_limit_seconds, q.points, q.explanation, q.image_id]);

// Makes room for the new questions. Answers point at question rows, so a quiz that was played or assigned hands its rows to
// an archived copy together with those games and assignments, and every old report keeps reading exactly what was asked.
// Lobbies that have not started stay on the live quiz and will play the edited questions.
async function retireQuestions(client: PoolClient, quizId: number): Promise<void> {
  const used = await client.query(
    `SELECT 1 WHERE EXISTS (SELECT 1 FROM game_sessions WHERE quiz_id = $1 AND status = 'game_finished')
                 OR EXISTS (SELECT 1 FROM assignments WHERE quiz_id = $1)`, [quizId]);
  if (!used.rowCount) {
    await client.query("DELETE FROM questions WHERE quiz_id = $1", [quizId]);
    return;
  }
  const { rows: [version] } = await client.query(
    `INSERT INTO quizzes (host_id, title, topic, difficulty, created_at, archived_at, version_of)
     SELECT host_id, title, topic, difficulty, created_at, NOW(), id FROM quizzes WHERE id = $1 RETURNING id`, [quizId]);
  await client.query("UPDATE questions SET quiz_id = $2 WHERE quiz_id = $1", [quizId, version.id]);
  await client.query("UPDATE game_sessions SET quiz_id = $2 WHERE quiz_id = $1 AND status = 'game_finished'", [quizId, version.id]);
  await client.query("UPDATE assignments SET quiz_id = $2 WHERE quiz_id = $1", [quizId, version.id]);
}

// PUT /api/quizzes/:id
// Replaces a quiz's title and its list of questions: the submitted list, in its order, is the quiz from now on. A question
// sent with its id inherits the fields it does not mention. Not possible mid-game or while homework is open.
export const updateQuiz = async (req: Request, res: Response): Promise<void> => {
  const quizId = parseId(req.params.id);
  const hostId = req.user!.userId;
  const { title, topic, difficulty, questions } = req.body ?? {};

  if (quizId === null) {
    res.status(400).json({ error: "Invalid quiz ID." });
    return;
  }
  const isQuestion = (q: unknown) => !!q && typeof q === "object" && ((q as { id?: unknown }).id === undefined || Number.isSafeInteger((q as { id?: unknown }).id));
  if (!validText(title, 255) || (topic !== undefined && !validText(topic, 255)) || (difficulty !== undefined && !validDifficulty(difficulty)) ||
      !Array.isArray(questions) || !validCount(questions.length) || !questions.every(isQuestion)) {
    res.status(400).json({ error: "Provide a title and 1–20 complete questions." });
    return;
  }

  const client = await pool.connect();
  const refuse = async (status: number, error: string) => {
    await client.query("ROLLBACK");
    res.status(status).json({ error });
  };
  try {
    await client.query("BEGIN");
    const quiz = await client.query(
      "SELECT id FROM quizzes WHERE id = $1 AND host_id = $2 AND archived_at IS NULL FOR UPDATE", [quizId, hostId]);
    if (!quiz.rowCount) return await refuse(404, "Quiz not found.");

    const running = await client.query("SELECT 1 FROM game_sessions WHERE quiz_id = $1 AND status = 'in_progress' LIMIT 1", [quizId]);
    if (running.rowCount) return await refuse(409, "A game of this quiz is in progress. Edit it after the game ends.");

    const homework = await client.query("SELECT 1 FROM assignments WHERE quiz_id = $1 AND deadline > clock_timestamp() LIMIT 1", [quizId]);
    if (homework.rowCount) return await refuse(409, "This quiz is assigned as homework that is still open. Edit it after the deadline.");

    const existing = (await client.query<QuestionRow>("SELECT * FROM questions WHERE quiz_id = $1 ORDER BY question_order, id", [quizId])).rows;
    const byId = new Map(existing.map(row => [row.id, row]));
    const ids = questions.flatMap(q => (q.id === undefined ? [] : [q.id as number]));
    if (new Set(ids).size !== ids.length || ids.some(id => !byId.has(id))) {
      return await refuse(400, "This quiz was changed somewhere else. Reload it and try again.");
    }

    const next = questions.map(q => merge(q, byId.get(q.id)));
    if (next.includes(null)) return await refuse(400, "Provide a title and 1–20 complete questions.");
    const complete = next as StoredQuestion[];
    if (!await ownsImages(client, hostId, complete)) return await refuse(400, IMAGE_GONE);

    if (JSON.stringify(complete.map(fingerprint)) !== JSON.stringify(existing.map(fingerprint))) {
      await retireQuestions(client, quizId);
      await insertQuestions(client, quizId, complete);
    }
    await client.query(
      "UPDATE quizzes SET title = $1, topic = COALESCE($3, topic), difficulty = COALESCE($4, difficulty), updated_at = NOW() WHERE id = $2",
      [title, quizId, topic ?? null, difficulty ?? null]);
    const saved = await client.query("SELECT * FROM quizzes WHERE id = $1", [quizId]);
    const savedQuestions = await client.query("SELECT * FROM questions WHERE quiz_id = $1 ORDER BY question_order ASC", [quizId]);
    await client.query("COMMIT");
    res.status(200).json({ ...saved.rows[0], questions: savedQuestions.rows });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    logger.error("quiz_update_failed", { err: error });
    res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
};
