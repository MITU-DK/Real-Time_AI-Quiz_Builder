import pool from '../db/pool';
import type { QuestionCountRow } from './reportShape';

// Per-question counts of one live game, shared by the report and the weak-spots summary so both read the same numbers.
export const questionCounts = (sessionId: number) => pool.query<QuestionCountRow>(
  `SELECT q.id, q.question_order, q.question_text, q.options, q.correct_option_index,
          COUNT(r.id)::int AS answered,
          (COUNT(*) FILTER (WHERE r.is_correct))::int AS correct,
          ROUND(AVG(r.response_time_ms))::int AS average_time_ms,
          (COUNT(*) FILTER (WHERE r.selected_option_index = 0))::int AS c0,
          (COUNT(*) FILTER (WHERE r.selected_option_index = 1))::int AS c1,
          (COUNT(*) FILTER (WHERE r.selected_option_index = 2))::int AS c2,
          (COUNT(*) FILTER (WHERE r.selected_option_index = 3))::int AS c3
     FROM questions q
     JOIN game_sessions s ON s.quiz_id = q.quiz_id AND s.id = $1
     LEFT JOIN responses r ON r.question_id = q.id AND r.session_id = $1
    GROUP BY q.id ORDER BY q.question_order, q.id`, [sessionId]);
