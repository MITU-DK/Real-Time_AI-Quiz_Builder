export type QuestionType = 'single' | 'true_false' | 'multi' | 'order' | 'text';
// What a player sends: one option number, a list of them, or a typed text.
export type PlayerAnswer = number | number[] | string;
// The key of multi (option numbers), order (the right sequence) and text (accepted answers) questions; null for the others.
export type AnswerKey = (number | string)[] | null;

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
  type: QuestionType;
  imageId: string | null;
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

// This player's place among all players. Sent only to players, whose `leaderboard` holds just the top five and their own row.
export interface OwnPlace { rank: number | null; players: number }

export interface QuestionEndPayload {
  questionIndex: number;
  correctOptionIndex: number | null;
  correctAnswer: AnswerKey;
  explanation: string | null;
  leaderboard: LeaderboardEntry[];
  you?: OwnPlace;
  teams: TeamStanding[];
  heist: { tDeadline: number; chests: number } | null; // null in a classic game, or when nobody was right
}

export type GameMode = 'classic' | 'heist';
export interface HeistTarget { playerId: number; nickname: string; score: number }
// A player's own chests. `boxes` stays null until one is picked.
export interface HeistChest {
  picked: number | null;
  boxes: { kind: 'points' | 'steal'; amount: number }[] | null;
  gained: number;
  stolen: number;
  victim: string | null;
  done: boolean;
}
export interface HeistReceipt { status: 'open' | 'closed' | 'refused' | 'empty'; chest?: HeistChest; targets?: HeistTarget[] }
export interface HeistMove { playerId: number; victimId: number | null; amount: number }
export interface HeistMovePayload { nickname: string; victim: string | null; amount: number; finished: number; chests: number }
export interface HeistEndPayload {
  questionIndex: number;
  leaderboard: LeaderboardEntry[];
  you?: OwnPlace;
  teams: TeamStanding[];
  moves: HeistMove[];
  people?: { playerId: number; nickname: string }[]; // the names of the others in this player's moves
}
// What a screen knows about the heist in progress. `mine` is null for the host and for players without a chest.
export interface HeistState {
  chests: number;
  finished: number;
  mine: HeistChest | null;
  targets: HeistTarget[];
  note: string;
  feed: (HeistMovePayload & { id: number })[];   // host screens, newest first
}

export interface GameOverPayload {
  finalLeaderboard: LeaderboardEntry[];
  you?: OwnPlace;
  teams: TeamStanding[];
}

export interface SyncTimeResponsePayload {
  t0: number;
  t1: number;
  t2: number;
}



export interface ReconciliationPayload {
  phase: 'lobby' | 'countdown' | 'question' | 'heist' | 'results' | 'game_over';
  mode: GameMode;
  heist: { tDeadline: number; chests: number; finished: number; mine: HeistChest | null; targets: HeistTarget[] } | null;
  players: { playerId: number; nickname: string }[];
  question: QuestionStartPayload | null;
  myAnswer: PlayerAnswer | null;
  myCorrect: boolean | null;
  myScore: number;
  answerCount: number;
  correctOptionIndex: number | null;
  correctAnswer: AnswerKey;
  explanation: string | null;
  leaderboard: LeaderboardEntry[];
  you?: OwnPlace;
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
  type: QuestionType;
  question_text: string;
  options: string[];
  correct_option_index: number | null;
  answer: AnswerKey;
  image_id: string | null;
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
  published_at: string | null;                // in the public library since; null = private
  questions?: QuizRow[];
}

// A quiz of the public library, as anyone sees it.
export interface LibraryQuiz {
  id: number;
  title: string;
  topic: string;
  difficulty: Quiz['difficulty'];
  published_at: string;
  author: string;
  question_count: number;
  copies: number;
}
export interface LibraryPage { quizzes: LibraryQuiz[]; nextCursor: string | null }
export type LibraryPreview = Omit<LibraryQuiz, 'question_count'> & {
  questions: Pick<QuizRow, 'id' | 'type' | 'question_text' | 'options' | 'image_id' | 'time_limit_seconds' | 'points'>[];
};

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
  | 'heist'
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
  choice: PlayerAnswer | null;
}

// One question as the editor sends it. `source_snippet` exists only on drafts written from the teacher's material (a passage of
// it, or null if none was found) and is never saved.
export type QuestionInput = Pick<QuizRow, 'question_text' | 'options' | 'correct_option_index'> &
  Partial<Pick<QuizRow, 'id' | 'type' | 'answer' | 'image_id' | 'explanation' | 'time_limit_seconds' | 'points'>> & { source_snippet?: string | null };

export interface QuizDraft {
  quiz_title: string;
  quiz_difficulty: Quiz['difficulty'];
  questions: QuestionInput[];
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

export interface ReportQuestion {
  questionId: number;
  order: number;
  type: QuestionType;
  text: string;
  options: string[];
  correctOptionIndex: number | null;
  answer: AnswerKey;
  answered: number;
  correctPercent: number;
  averageTimeMs: number | null;
  optionCounts: number[];            // empty for order and text questions
  topAnswers: { text: string; count: number; correct: boolean }[]; // text questions only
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

export interface AttemptQuestion { index: number; type: QuestionType; imageId: string | null; text: string; options: string[]; timeLimitSeconds: number; msLeft: number }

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
  correctOptionIndex?: number | null;
  correctAnswer?: AnswerKey;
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

// Smart practice

export interface PracticeSource { from: 'homework' | 'game'; code: string; token: string }
export interface PracticeAdded { practiceToken: string | null; mistakes: number; added: number }
export interface PracticeCard { id: number; step: number; type: QuestionType; text: string; options: string[]; imageId: string | null }
export interface PracticeState {
  due: number;
  learned: number;
  total: number;
  next: { day: string; count: number } | null;
  card: PracticeCard | null;
}
export type PracticeAnswerResult =
  | { status: 'not_due'; state: PracticeState }
  | {
    status: 'accepted'; correct: boolean; correctOptionIndex: number | null; correctAnswer: AnswerKey;
    explanation: string | null; nextDay: string | null; state: PracticeState;
  };
