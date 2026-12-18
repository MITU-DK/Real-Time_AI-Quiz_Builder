//  Socket Event Payloads (mirrored from backend) ─

export interface PlayerJoinedPayload {
  playerId: number;
  nickname: string;
  totalPlayers: number;
}

export interface PlayerLeftPayload {
  playerId: number;
  nickname: string;
  totalPlayers: number;
}

export interface QuestionStartPayload {
  playerCount: number;
  questionIndex: number;
  questionText: string;
  options: string[];
  timeLimitSeconds: number;
  points: number;
  tDeadline: number; // absolute UTC ms
}

export interface LeaderboardEntry {
  playerId: number;
  nickname: string;
  score: number;
  streak?: number;   // question_end only: consecutive correct answers after this question
  bonus?: number;    // question_end only: this question's streak bonus
  teamIndex?: number | null;
}

// One team's standing: the average of its members' scores.
export interface TeamStanding {
  teamIndex: number;
  name: string;
  members: number;
  average: number;
}

export interface TeamAssignment { playerId: number; teamIndex: number }

export interface QuestionEndPayload {
  questionIndex: number;
  correctOptionIndex: number;
  explanation: string | null;
  leaderboard: LeaderboardEntry[];
  teams: TeamStanding[];
}

export interface GameOverPayload {
  finalLeaderboard: LeaderboardEntry[];
  teams: TeamStanding[];
}

export interface SyncTimeResponsePayload {
  t0: number;
  t1: number;
  t2: number;
}



export interface ReconciliationPayload {
  phase: 'lobby' | 'countdown' | 'question' | 'results' | 'game_over';
  players: { playerId: number; nickname: string }[];
  question: QuestionStartPayload | null;
  myAnswer: number | null;
  myScore: number;
  answerCount: number;
  correctOptionIndex: number | null;
  explanation: string | null;
  leaderboard: LeaderboardEntry[];
  teamCount: number;
  assignments: TeamAssignment[];
  teams: TeamStanding[];
}

//  REST API Types 

export interface AuthResponse {
  token: string;
  user: {
    id: number;
    email: string;
    display_name: string;
  };
}

export interface QuizRow {
  id: number;
  quiz_id: number;
  question_text: string;
  options: string[];
  correct_option_index: number;
  time_limit_seconds: number;
  points: number;
  question_order: number;
  explanation?: string | null;
  created_at: string;
}

export interface Quiz {
  id: number;
  host_id: number;
  title: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  created_at: string;
  updated_at: string;
  questions?: QuizRow[];
}

export interface HostGameResponse {
  message: string;
  pin: string;
  sessionId: number;
}

export interface GameResultEntry {
  playerId: number;
  nickname: string;
  score: number;
  finalRank: number | null;
  teamIndex: number | null;
}

export interface GameResultsResponse {
  pin: string;
  status: string;
  players: GameResultEntry[];
  teams: TeamStanding[];
}

//  Game State Types 

export type GamePhase =
  | 'idle'
  | 'lobby'
  | 'countdown'
  | 'question'
  | 'results'
  | 'leaderboard'
  | 'game_over';

export interface Player {
  playerId: number;
  nickname: string;
}

export interface AnswerReceipt {
  pin: string;
  questionIndex: number;
  status: 'accepted' | 'duplicate' | 'closed';
  choice: number | null;
}

export interface QuizDraft {
  quiz_title: string;
  quiz_difficulty: Quiz['difficulty'];
  // `source_snippet` exists only on drafts written from the teacher's material: a passage of it, or null if none was found.
  questions: (Pick<QuizRow, 'question_text' | 'options' | 'correct_option_index' | 'explanation'> & { source_snippet?: string | null })[];
  points: number;
  time_limit_seconds: number;
}

export interface QuizPage {
  quizzes: Quiz[];
  total: number;
  nextCursor: number | null;
}

export interface SessionSummary {
  id: number;
  pin: string;
  status: 'in_progress' | 'game_finished';
  created_at: string;
  finished_at: string | null;
  quiz_id: number;
  quiz_title: string;
  player_count: number;
}

export interface SessionPage {
  sessions: SessionSummary[];
  nextCursor: number | null;
}

export interface QuizEdit {
  id: number;
  question_text: string;
  options: string[];
  correct_option_index: number;
  explanation?: string | null; // "" or null clears it; leaving it out keeps the stored one
}

export interface ReportQuestion {
  questionId: number;
  order: number;
  text: string;
  options: string[];
  correctOptionIndex: number;
  answered: number;
  correctPercent: number;
  averageTimeMs: number | null;
  optionCounts: number[];
  mostChosenWrongOption: number | null;
}

export interface ReportPlayer {
  playerId: number;
  nickname: string;
  score: number;
  finalRank: number | null;
  correctAnswers: number;
  answered: number;
}

export interface WeakSpotsSummary {
  bullets: string[];
  generatedAt: string;
}

export interface GameReport {
  pin?: string;   // a live game
  code?: string;  // a homework assignment
  questions: ReportQuestion[];
  players: ReportPlayer[];
  summary?: WeakSpotsSummary | null; // live games only: the AI summary written earlier, if any
}

// Homework mode

export interface AssignmentInfo { title: string; deadline: string; open: boolean; questionCount: number }

export interface AttemptQuestion { index: number; text: string; options: string[]; timeLimitSeconds: number; msLeft: number }

export interface AttemptState {
  nickname: string;
  score: number;
  answered: number;
  total: number;
  phase: 'question' | 'finished';
  question?: AttemptQuestion;
}

export interface AttemptAnswerResult {
  status: 'accepted' | 'late' | 'duplicate' | 'wrong_question';
  correct?: boolean;
  correctOptionIndex?: number;
  pointsAwarded?: number;
  state: AttemptState;
}

export interface AssignmentSummary {
  id: number; code: string; quizTitle: string; deadline: string; open: boolean; attempts: number; finished: number;
}

export interface AssignmentSubmission {
  rank: number; nickname: string; score: number; answered: number; total: number; status: 'in_progress' | 'finished';
}

export interface AssignmentSubmissions {
  assignment: { id: number; code: string; quizTitle: string; deadline: string; open: boolean };
  submissions: AssignmentSubmission[];
}
