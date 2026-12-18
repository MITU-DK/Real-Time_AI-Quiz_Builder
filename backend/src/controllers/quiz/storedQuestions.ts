import type { PoolClient } from 'pg';
import type { QuestionRow } from '../../types';
import type { StoredQuestion } from '../../schemas/quizValidation';

// Writes a quiz's questions in the given order, inside the caller's transaction.
export async function insertQuestions(client: PoolClient, quizId: number, questions: StoredQuestion[]): Promise<QuestionRow[]> {
  const rows: QuestionRow[] = [];
  for (const [order, q] of questions.entries()) {
    const { rows: [row] } = await client.query<QuestionRow>(
      `INSERT INTO questions (quiz_id, type, question_text, options, correct_option_index, answer, time_limit_seconds, points,
                              question_order, explanation, image_id)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7, $8, $9, $10, $11) RETURNING *`,
      [quizId, q.type, q.question_text, JSON.stringify(q.options), q.correct_option_index, q.answer && JSON.stringify(q.answer),
       q.time_limit_seconds, q.points, order, q.explanation, q.image_id]);
    rows.push(row);
  }
  return rows;
}

// Every image a question uses must be one this host uploaded, or one that came with a quiz they copied from the library.
export async function ownsImages(client: PoolClient, hostId: number, questions: StoredQuestion[]): Promise<boolean> {
  const ids = [...new Set(questions.flatMap(q => (q.image_id ? [q.image_id.toLowerCase()] : [])))];
  if (!ids.length) return true;
  // The share lock keeps the weekly clean-up of unused images from removing one while it is being attached.
  const owned = await client.query(
    `SELECT i.id FROM question_images i WHERE i.id = ANY($1::uuid[]) AND (i.host_id = $2
        OR EXISTS (SELECT 1 FROM questions x JOIN quizzes z ON z.id = x.quiz_id WHERE x.image_id = i.id AND z.host_id = $2)) FOR SHARE OF i`, [ids, hostId]);
  return owned.rowCount === ids.length;
}

export const IMAGE_GONE = 'A picture in this quiz is no longer available. Upload it again.';
