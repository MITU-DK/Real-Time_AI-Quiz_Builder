import pool from '../db/pool';
import type { QuestionCountRow } from './reportShape';

// The per-question counts a report shows. `r` is the table of stored answers (responses or attempt_answers) already joined
// to question `q`; `sameAudience` picks the rows of `t`, the same table, that belong to the same game or assignment.
export const countColumns = (table: 'responses' | 'attempt_answers', sameAudience: string) => `
  q.id, q.question_order, q.type, q.question_text, q.options, q.correct_option_index, q.answer,
  COUNT(r.id)::int AS answered,
  (COUNT(*) FILTER (WHERE r.is_correct))::int AS correct,
  ROUND(AVG(r.response_time_ms))::int AS average_time_ms,
  ${[0, 1, 2, 3].map(n => `(COUNT(*) FILTER (WHERE r.selected_option_index = ${n} OR (q.type = 'multi' AND r.given @> '${n}')))::int AS c${n}`).join(',\n  ')},
  CASE WHEN q.type = 'text' THEN (
    SELECT COALESCE(json_agg(top), '[]') FROM (
      SELECT plain_answer(t.given #>> '{}') AS text, COUNT(*)::int AS count, bool_or(t.is_correct) AS correct
        FROM ${table} t WHERE t.question_id = q.id AND ${sameAudience}
       GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5) top) END AS top_answers`;

// Per-question counts of one live game, shared by the report and the weak-spots summary so both read the same numbers.
export const questionCounts = (sessionId: number) => pool.query<QuestionCountRow>(
  `SELECT ${countColumns('responses', 't.session_id = $1')}
     FROM questions q
     JOIN game_sessions s ON s.quiz_id = q.quiz_id AND s.id = $1
     LEFT JOIN responses r ON r.question_id = q.id AND r.session_id = $1
    GROUP BY q.id ORDER BY q.question_order, q.id`, [sessionId]);
