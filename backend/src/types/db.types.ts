import type { QuestionType } from '../schemas/quizValidation';

// ─── Database Row Types ───────────────────────────────────────────────────────
// These mirror the exact column shapes returned by PostgreSQL queries (pg rows).

export interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  display_name: string;
  created_at: Date;
  updated_at: Date;
}

export interface QuizRow {
  id: number;
  host_id: number;
  title: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  created_at: Date;
  updated_at: Date;
  published_at: Date | null;   // in the public library since; null = private
  copied_from: number | null;
}

export interface QuestionRow {
  id: number;
  quiz_id: number;
  type: QuestionType;
  question_text: string;
  options: string[]; // JSONB; its length depends on the type
  correct_option_index: number | null;
  answer: (number | string)[] | null; // the key of multi, order and text questions
  image_id: string | null;
  time_limit_seconds: number;
  points: number;
  question_order: number;
  explanation: string | null; // shown to players after the round; at most 500 characters
  created_at: Date;
}

export interface GameSessionRow {
  id: number;
  quiz_id: number;
  host_id: number;
  pin: string;
  status: 'lobby_waiting' | 'in_progress' | 'game_finished';
  current_question_index: number;
  started_at: Date | null;
  finished_at: Date | null;
  created_at: Date;
}

export interface ParticipantRow {
  id: number;
  session_id: number;
  nickname: string;
  score: number;
  joined_at: Date;
}
