import pool from '../../db/pool';
import { QuestionRow, QuizRow } from '../../types';

// Copies a quiz and its questions into a teacher's account. From 'own' it must be theirs; from the 'library' it must be
// published. Returns null when it is not. A copy always starts private.
export async function copyQuiz(quizId: number, hostId: number, from: 'own' | 'library'): Promise<(QuizRow & { questions: QuestionRow[] }) | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // The lock keeps a simultaneous edit from moving the questions away between the statements.
    const source = await client.query(
      `SELECT id FROM quizzes WHERE id = $1 AND archived_at IS NULL AND ${from === 'own' ? 'host_id = $2' : 'published_at IS NOT NULL AND $2::int IS NOT NULL'} FOR SHARE`,
      [quizId, hostId]);
    if (!source.rowCount) { await client.query('ROLLBACK'); return null; }
    const { rows: [quiz] } = await client.query<QuizRow>(
      `INSERT INTO quizzes (host_id, title, topic, difficulty, copied_from)
       SELECT $2, CASE WHEN $3 THEN left('Copy of ' || title, 255) ELSE title END, topic, difficulty, CASE WHEN NOT $3 THEN id END
         FROM quizzes WHERE id = $1 RETURNING *`, [quizId, hostId, from === 'own']);
    const questions = await client.query<QuestionRow>(
      `INSERT INTO questions (quiz_id, type, question_text, options, correct_option_index, answer, time_limit_seconds, points,
                              question_order, explanation, image_id)
       SELECT $2, type, question_text, options, correct_option_index, answer, time_limit_seconds, points, question_order, explanation, image_id
         FROM questions WHERE quiz_id = $1 ORDER BY question_order, id RETURNING *`, [quizId, quiz.id]);
    await client.query('COMMIT');
    return { ...quiz, questions: questions.rows };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
