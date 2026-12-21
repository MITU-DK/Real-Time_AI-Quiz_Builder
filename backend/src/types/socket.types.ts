import type { QuestionType } from '../schemas/quizValidation';

//  Socket.IO Types 
// All event contracts and payload shapes for the /game WebSocket namespace.

//Phase 3: Lobby Payloads 

// Player joins the lobby by entering a PIN and nickname
export interface JoinRoomPayload {
  resumeToken?: string;
  pin: string;
  nickname: string;
}

// Server → host screens: a new player has appeared in the lobby
export interface PlayerJoinedPayload {
  playerId: number;
  nickname: string;
  totalPlayers: number;
}

// Server → host screens: a player has left (disconnect, timeout or removed)
export interface PlayerLeftPayload {
  playerId: number;
  nickname: string;
  totalPlayers: number;
}
// What a player sent: one option number, a list of them, or a typed text.
export type PlayerAnswer = number | number[] | string;

// Server → all clients: a question is now active
export interface QuestionStartPayload {
  playerCount: number;
  questionIndex: number;
  questionText: string;
  type: QuestionType;
  imageId: string | null;
  options: string[];               // what players choose from; never says which is right, and "order" items arrive mixed
  timeLimitSeconds: number;
  points: number;                  // max possible score for this question
  tDeadline: number;               // absolute UTC millisecond when answers stop being accepted
}

// One team's standing: the average of its members' scores (members with no team are never counted).
export interface TeamStanding {
  teamIndex: number;
  name: string;
  members: number;
  average: number;
}

// One row in the leaderboard (used in QuestionEndPayload and GameOverPayload)
export interface LeaderboardEntry {
  playerId: number;
  nickname: string;
  score: number;
  streak?: number;     // question_end only: consecutive correct answers after this question
  bonus?: number;      // question_end only: this question's streak bonus (already inside score)
  teamIndex?: number | null;
}
// Only in what a player receives: their place among all players. Their `leaderboard` then holds just the top five and their own row.
export interface OwnPlace { rank: number | null; players: number }

export interface SyncTimeResponsePayload {
  t0: number; // echoed back so the client can compute round-trip time
  t1: number; // server timestamp at ingestion (ms)
  t2: number; // server timestamp just before sending the reply (ms)
}
// Server → host only: confirmed they have joined the room



// Server → reconnecting player: their current game state snapshot
export interface ReconciliationPayload {
  phase: 'lobby' | 'countdown' | 'question' | 'heist' | 'results' | 'game_over';
  players: { playerId: number; nickname: string }[];
  question: QuestionStartPayload | null;
  myAnswer: PlayerAnswer | null;
  myCorrect: boolean | null;        // once the round has closed
  myScore: number;
  answerCount: number;
  correctOptionIndex: number | null;
  correctAnswer: (number | string)[] | null;
  explanation: string | null;       // once the round has closed
  leaderboard: LeaderboardEntry[];
  you?: OwnPlace;
  mode: GameMode;
  heist: { tDeadline: number; chests: number; finished: number; mine: HeistChest | null; targets: HeistTarget[] } | null;
  teamCount: number;
  assignments: { playerId: number; teamIndex: number }[];
  teams: TeamStanding[];
}

// ─── Phase 4: Game Loop Payloads 

// NTP Clock Sync — client sends t0, server echoes back with t1 and t2.
// Client computes offset = ((t1 - t0) + (t2 - t3)) / 2 to align its visual timer.
export interface SyncTimePayload {
  t0: number; // client's local timestamp at send time (ms)
}

// Host joining the WebSocket room (separate event from player join)
export interface JoinAsHostPayload {
  pin: string;
  token: string;
}


// Player submitting their answer for the current question
export interface SubmitAnswerPayload {
  pin: string;
  questionIndex: number;           // guards against stale submissions for the wrong question
  selectedOptionIndex?: 0 | 1 | 2 | 3; // multiple choice and true/false
  answer?: number[] | string;          // every other type; exactly one of the two is sent
}

// Server → all clients: a question has closed
export interface QuestionEndPayload {
  questionIndex: number;
  correctOptionIndex: number | null;          // null for types whose key is in correctAnswer
  correctAnswer: (number | string)[] | null;
  explanation: string | null;      // why the answer is right; null when the host wrote none
  leaderboard: LeaderboardEntry[]; // sorted highest score first
  you?: OwnPlace;
  teams: TeamStanding[];           // empty when the game has no teams
  heist: { tDeadline: number; chests: number } | null; // chests to open before the leaderboard; null in a classic game
}

// ─── Heist mode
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
export interface HeistReceipt {
  status: 'open' | 'closed' | 'refused' | 'empty'; // empty: that player has nothing left, pick another from `targets`
  chest?: HeistChest;
  targets?: HeistTarget[];
  moved?: boolean;                                 // server only: this request finished the chest
}
export interface HeistMove { playerId: number; victimId: number | null; amount: number }

// Server → all clients: the entire game is over
export interface GameOverPayload {
  finalLeaderboard: LeaderboardEntry[];
  you?: OwnPlace;
  teams: TeamStanding[];
}

export interface HeistEndPayload {
  questionIndex: number;
  leaderboard: LeaderboardEntry[];
  you?: OwnPlace;
  teams: TeamStanding[];
  moves: HeistMove[];                                  // a player receives only the ones they were part of
  people?: { playerId: number; nickname: string }[];   // and the names of the others in those
}
// The host screens receive every assignment, a player only their own.
export interface TeamsPayload { teamCount: number; assignments: { playerId: number; teamIndex: number }[] }

// ─── Socket.IO Event Maps
// These are the typed contracts passed to the Socket.IO Server constructor.

// Events CLIENTS send TO the server
export interface ClientToServerEvents {
  // Phase 3
  join_room: (payload: JoinRoomPayload) => void;
  rejoin_room: (payload: { playerId: number; pin: string; resumeToken: string }) => void;

  // Phase 4
  join_as_host: (payload: JoinAsHostPayload) => void;   // host enters the socket room
  sync_time: (payload: SyncTimePayload) => void;     // NTP clock handshake
  start_game: (payload: { pin: string }) => void;     // host requests the game to start (backend owns the countdown)
  set_teams: (payload: { pin: string; teamCount: number }) => void;                   // host: 0 = off, else 2–4 teams
  move_player: (payload: { pin: string; playerId: number; teamIndex: number }) => void; // host: lobby only
  remove_player: (payload: { pin: string; playerId: number }) => void; // host: lobby or game
  close_lobby: (payload: { pin: string }) => void; // host: lobby only
  set_mode: (payload: { pin: string; mode: GameMode }) => void;                       // host: lobby only
  open_chest: (payload: { pin: string; questionIndex: number; box: number }, acknowledge?: (receipt: HeistReceipt) => void) => void;
  steal_from: (payload: { pin: string; questionIndex: number; playerId: number }, acknowledge?: (receipt: HeistReceipt) => void) => void;
  send_reaction: (payload: { pin: string; emoji: string }) => void; // player sends an emoji to the host screen
  submit_answer: (payload: SubmitAnswerPayload, acknowledge?: (receipt: AnswerReceipt) => void) => void; // player submits their choice
}

// Events the SERVER sends TO clients
export interface ServerToClientEvents {
  // Phase 3 — lobby presence
  player_registered: (data: { playerId: number; nickname: string; pin: string; resumeToken: string }) => void;
  player_joined: (data: PlayerJoinedPayload) => void;
  player_left: (data: PlayerLeftPayload) => void;
  removed_from_game: (data: { pin: string }) => void; // only to the player the host removed
  game_closed: (data: { pin: string }) => void; // the host left the lobby before starting
  reconciled: (data: ReconciliationPayload) => void;
  error: (message: string) => void;

  // Phase 4 — game loop
  show_countdown: (data: { tDeadline: number }) => void; // absolute UTC ms when countdown ends
  sync_time_response: (data: SyncTimeResponsePayload) => void;
  answer_count_updated: (data: { answerCount: number; questionIndex: number }) => void;
  question_start: (data: QuestionStartPayload) => void;
  question_end: (data: QuestionEndPayload) => void;
  game_over: (data: GameOverPayload) => void;
  teams_updated: (data: TeamsPayload) => void;
  mode_updated: (data: { mode: GameMode }) => void;
  heist_move: (data: { nickname: string; victim: string | null; amount: number; finished: number; chests: number }) => void; // host room only
  heist_end: (data: HeistEndPayload) => void;
  reaction: (data: { emoji: string; nickname: string }) => void; // host room only
}

// ─── Socket Metadata 
// Data stored on each socket instance (socket.data).
// Set during join_room (player) or join_as_host (host).

export interface SocketData {
  nickname?: string;
  playerSession?: { sessionId: number; pin: string; playerId: number };
  host?: { userId: number; pin: string; expiresAt: number };
}

export type GameNamespace = import('socket.io').Namespace<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;
export type GameSocket = import('socket.io').Socket<ClientToServerEvents, ServerToClientEvents, {}, SocketData>;

export interface AnswerReceipt {
  pin: string;
  questionIndex: number;
  status: 'accepted' | 'duplicate' | 'closed';
  choice: PlayerAnswer | null;
}
